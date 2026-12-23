import { fork } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { constants, setPriority } from 'node:os'
import { basename, dirname, extname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { chunks, fold, ftsPhrases, ftsQuery, fuse, translations } from './bank-text.mjs'
import { encyclopediaSearch, loadLeadVectors, openEncyclopedia } from './encyclopedia.mjs'
import { DIM, embedder, vectorStore } from './vectors.mjs'

export { chunks, fold, ftsQuery, fuse }

/**
 * Bilgi bankası süreci: belgeleri dizinler ve arar.
 *
 * Köprüden ayrı ve düşük öncelikli çalışır; binlerce belge okunurken Cador'un
 * sesi takılmasın. İki dizin tutar: kelime (SQLite FTS5) ve anlam (bge-m3
 * vektörleri, int8). Sonuçlar birleştirilir. Aynı içerikteki kopyalar bir kez
 * dizinlenir. Veritabanı diskte bu bilgisayarda kalır.
 */

/** Anlam dizinine giren parça sayısı; uzun tabloların kalanı kelimeyle bulunur. */
const VEC_CHUNKS = 20
const MAX_FILE = 80e6
const READERS = 5
const TYPES = /\.(pdf|docx?|xls[xm]?|pptx|txt|md|csv)$/i
const SKIP = /^(\.|~\$|node_modules$|\$RECYCLE|System Volume|__pycache__|Cador)/i
/** Parola ve cüzdan listeleri bilgi bankasına girmez. */
const PRIVATE = /[sş]ifre|parola|passwor|passwd|c[uü]zdan|wallet|seed.?phrase|recovery.?(key|code)|bitlocker|kredi.?kart/i

export function openBank(file) {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA busy_timeout=15000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS docs(hash TEXT PRIMARY KEY, state TEXT NOT NULL, note TEXT);
    CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, mtime REAL, size INTEGER, hash TEXT, seen INTEGER);
    CREATE INDEX IF NOT EXISTS files_hash ON files(hash);
    CREATE TABLE IF NOT EXISTS chunks(id INTEGER PRIMARY KEY, hash TEXT, loc TEXT, text TEXT, vec BLOB);
    CREATE INDEX IF NOT EXISTS chunks_hash ON chunks(hash);
    CREATE INDEX IF NOT EXISTS chunks_novec ON chunks(id) WHERE vec IS NULL;
    CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts5(body, content='', contentless_delete=1);
  `)
  const q = {
    file: db.prepare('SELECT mtime,size,hash FROM files WHERE path=?'),
    touch: db.prepare('UPDATE files SET seen=? WHERE path=?'),
    putFile: db.prepare('INSERT INTO files VALUES(?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET mtime=excluded.mtime,size=excluded.size,hash=excluded.hash,seen=excluded.seen'),
    doc: db.prepare('SELECT state FROM docs WHERE hash=?'),
    putDoc: db.prepare('INSERT OR REPLACE INTO docs VALUES(?,?,?)'),
    putChunk: db.prepare('INSERT INTO chunks(hash,loc,text,vec) VALUES(?,?,?,?)'),
    putFts: db.prepare('INSERT INTO fts(rowid,body) VALUES(?,?)'),
    setVec: db.prepare('UPDATE chunks SET vec=? WHERE id=?'),
    noVec: db.prepare('SELECT id,text,hash FROM chunks WHERE vec IS NULL AND id>? ORDER BY id LIMIT ?'),
    match: db.prepare('SELECT rowid AS id FROM fts WHERE fts MATCH ? ORDER BY rank LIMIT 60'),
    chunk: db.prepare('SELECT hash,loc,text FROM chunks WHERE id=?'),
    paths: db.prepare('SELECT path,mtime FROM files WHERE hash=? ORDER BY mtime DESC'),
  }
  // FTS5 kendi iç tablolarına yazarken 2^53'ü aşan satır numaraları bırakır;
  // node:sqlite bunu sayı olarak okuyamayıp belgeyi atlatırdı.
  for (const k of ['touch', 'putFile', 'putDoc', 'putChunk', 'putFts', 'setVec']) q[k].setReadBigInts(true)
  const tx = (fn) => {
    db.exec('BEGIN')
    try {
      const r = fn()
      db.exec('COMMIT')
      return r
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return { db, q, tx }
}

/** Belgeyi ve parçalarını tek işlemde yazar. */
export function addDoc({ q, tx }, hash, name, parts) {
  const list = chunks(parts)
  tx(() => {
    for (const [i, c] of list.entries()) {
      const { lastInsertRowid } = q.putChunk.run(hash, c.loc, c.text, i < VEC_CHUNKS ? null : new Uint8Array(0))
      q.putFts.run(lastInsertRowid, fold(`${name}\n${c.text}`))
    }
    q.putDoc.run(hash, list.length ? 'tamam' : 'metinsiz', null)
  })
  return list.length
}

/** Artık hiçbir dosyanın kullanmadığı belgeleri siler. */
export function prune({ db, tx }) {
  tx(() => {
    db.exec(`
      DELETE FROM fts WHERE rowid IN (SELECT id FROM chunks WHERE hash NOT IN (SELECT hash FROM files WHERE hash IS NOT NULL));
      DELETE FROM chunks WHERE hash NOT IN (SELECT hash FROM files WHERE hash IS NOT NULL);
      DELETE FROM docs WHERE hash NOT IN (SELECT hash FROM files WHERE hash IS NOT NULL);
    `)
  })
}

// --------------------------------------------------------------------------
// Alt süreç olarak
// --------------------------------------------------------------------------

/**
 * Dizinden çıkarılacak dosyalar.
 *
 * Dizin saatler süren bir iştir ve bir ayar hatası onu bir kerede silebilirdi
 * (bir kez sildi de). Bu yüzden: klasör listesi boşsa ya da kök klasör yerinde
 * değilse hiçbir şey silinmez; belgelerin beşte birinden çoğu birden kaybolmuş
 * görünüyorsa bu silme değil arızadır, dizine dokunulmaz.
 */
export function vanished(missing, total, folders, live) {
  if (!folders.length) return { gone: [], held: missing.length }
  const gone = missing.filter((p) => {
    const root = folders.find((r) => p.startsWith(r.endsWith(sep) ? r : r + sep))
    return !root || live.includes(root)
  })
  return gone.length > 20 && gone.length > total / 5 ? { gone: [], held: gone.length } : { gone, held: 0 }
}

/** Bir belge topluluğu: kendi veritabanı, klasörleri ve vektörleri. */
function collection({ file, folders, embed }) {
  const bank = openBank(file)
  const { db, q } = bank
  const progress = { state: 'hazır', found: 0, read: 0, failed: 0, vectors: 0, finishedAt: null }
  const store = vectorStore()
  const loadVectors = () => {
    store.clear()
    for (const r of db.prepare(`SELECT id,vec FROM chunks WHERE length(vec) = ${DIM}`).iterate()) store.push(r.id, new Int8Array(r.vec.buffer, r.vec.byteOffset, DIM))
  }
  loadVectors()

  const search = ({ query, folder, limit = 8, vec }) => {
    const match = ftsQuery(query)
    const words = match ? q.match.all(match).map((r) => r.id) : []
    // Terim karşılıkları, sorudaki adlarla (firma, proje, numara) birlikte aranır.
    const foreign = ftsPhrases(translations(query))
    const names = (query.match(/\b[A-ZÇĞİÖŞÜ][\p{L}\p{N}&-]*|\b[\p{L}-]*\d[\p{L}\d-]*/gu) ?? []).flatMap((w) => ftsPhrases([w]))
    const translated = foreign.length
      ? q.match.all(names.length ? `(${foreign.join(' OR ')}) AND (${names.join(' OR ')})` : foreign.join(' OR ')).map((r) => r.id)
      : []
    // Birden çok terim varsa hepsinin birlikte geçtiği parçalar en değerlisidir.
    const groups = translated.length && names.length ? q.match.all([...new Set([foreign[0], ...foreign.filter((f) => /value|total/.test(f)).slice(0, 1), ...names.slice(0, 2)])].join(' AND ')).map((r) => r.id) : []
    const meaning = vec && store.size ? store.nearest(vec, 60) : []
    const want = folder ? fold(folder) : ''
    const perDoc = new Map()
    const hits = []
    for (const id of fuse(words, meaning, translated, groups, groups)) {
      const c = q.chunk.get(id)
      if (!c) continue
      const files = q.paths.all(c.hash).filter((f) => !want || fold(f.path).includes(want))
      if (!files.length || (perDoc.get(c.hash) ?? 0) >= 2) continue
      perDoc.set(c.hash, (perDoc.get(c.hash) ?? 0) + 1)
      hits.push({ path: files[0].path, copies: files.length - 1, at: files[0].mtime, loc: c.loc, text: c.text })
      if (hits.length >= limit) break
    }
    return hits
  }

  // --- Dizinleme ----------------------------------------------------------

  const readerPath = join(dirname(fileURLToPath(import.meta.url)), 'bank-extract.mjs')
  /** Zaman aşımında ya da çökmede kendini yenileyen okuyucu. */
  const makeReader = () => {
    let child = null
    let seq = 0
    return {
      read: (path) =>
        new Promise((resolve) => {
          child ??= fork(readerPath, { execArgv: ['--max-old-space-size=1500'], stdio: 'ignore' })
          const c = child
          const id = ++seq
          const end = (r, dead) => {
            clearTimeout(timer)
            c.off('message', on)
            c.off('exit', gone)
            if (dead) {
              child = null
              c.kill()
            }
            resolve(r)
          }
          const on = (m) => m.id === id && end(m)
          const gone = () => end({ error: 'okuyucu kapandı' }, true)
          const timer = setTimeout(() => end({ error: 'zaman aşımı' }, true), 45_000)
          c.on('message', on)
          c.once('exit', gone)
          c.send({ id, path })
        }),
      stop: () => child?.kill(),
    }
  }

  async function* walk(root) {
    const stack = [root]
    while (stack.length) {
      const d = stack.pop()
      let list
      try {
        list = await readdir(d, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of list) {
        if (SKIP.test(e.name) || e.isSymbolicLink()) continue
        const p = join(d, e.name)
        if (e.isDirectory()) stack.push(p)
        else if (TYPES.test(e.name) && !PRIVATE.test(e.name)) yield p
      }
    }
  }

  let running = false
  const build = async () => {
    if (running || !folders.length) return
    running = true
    Object.assign(progress, { state: 'belgeler okunuyor', found: 0, read: 0, failed: 0 })
    const run = Date.now()
    try {
      const todo = []
      const live = folders.filter((f) => existsSync(f))
      for (const root of live) {
        for await (const path of walk(root)) {
          const s = await stat(path).catch(() => null)
          if (!s || s.size > MAX_FILE || !s.size) continue
          progress.found++
          const old = q.file.get(path)
          if (old && old.mtime === s.mtimeMs && old.size === s.size && old.hash) q.touch.run(run, path)
          else todo.push({ path, s })
        }
      }
      // Yeni ve küçük belgeler önce: banka birkaç dakikada işe yarar hâle gelsin.
      todo.sort((a, b) => b.s.mtimeMs - a.s.mtimeMs)
      progress.todo = todo.length
      const busy = new Set()
      await Promise.all(
        Array.from({ length: READERS }, async () => {
          const reader = makeReader()
          for (let job; (job = todo.shift()); progress.read++) {
            const { path, s } = job
            try {
              const hash = createHash('sha1').update(await readFile(path)).digest('hex')
              if (!q.doc.get(hash) && !busy.has(hash)) {
                busy.add(hash)
                const r = await reader.read(path)
                if (r.error) {
                  progress.failed++
                  q.putDoc.run(hash, 'okunamadı', r.error)
                } else addDoc(bank, hash, `${basename(path, extname(path))} ${basename(dirname(path))}`, r.parts)
              }
              q.putFile.run(path, s.mtimeMs, s.size, hash, run)
            } catch (err) {
              progress.failed++
              progress.note = err.message
            }
          }
          reader.stop()
        }),
      )
      const total = db.prepare('SELECT COUNT(*) n FROM files').get().n
      const lost = vanished(db.prepare('SELECT path FROM files WHERE seen<>?').all(run).map((r) => r.path), total, folders, live)
      if (lost.held) progress.note = `${lost.held} belge bulunamadı ama dizinden silinmedi (toplu kayıp şüphesi)`
      for (const p of lost.gone) db.prepare('DELETE FROM files WHERE path=?').run(p)
      prune(bank)
      loadVectors()
      progress.state = 'anlam dizini kuruluyor'
      let last = 0
      let misses = 0
      for (;;) {
        const rows = q.noVec.all(last, 32)
        if (!rows.length) break
        try {
          const vecs = await embed(rows.map((r) => `${basename(q.paths.get(r.hash)?.path ?? '')}\n${r.text}`), 120_000)
          bank.tx(() => rows.forEach((r, i) => q.setVec.run(new Uint8Array(vecs[i].buffer), r.id)))
          rows.forEach((r, i) => store.push(r.id, vecs[i]))
          misses = 0
        } catch (err) {
          progress.note = err.message
          if (++misses < 4) {
            await new Promise((r) => setTimeout(r, 5000))
            continue
          }
          break
        }
        last = rows[rows.length - 1].id
        progress.vectors = store.size
      }
      progress.state = 'hazır'
      progress.finishedAt = new Date().toISOString()
    } catch (err) {
      progress.state = 'hata'
      progress.note = err.message
    } finally {
      running = false
    }
  }

  const status = () => ({
    ...progress,
    folders,
    files: db.prepare('SELECT COUNT(*) n FROM files').get().n,
    unique: db.prepare("SELECT COUNT(*) n FROM docs WHERE state='tamam'").get().n,
    scanned: db.prepare("SELECT COUNT(*) n FROM docs WHERE state='metinsiz'").get().n,
    unreadable: db.prepare("SELECT COUNT(*) n FROM docs WHERE state='okunamadı'").get().n,
    chunks: db.prepare('SELECT COUNT(*) n FROM chunks').get().n,
    vectors: store.size,
  })
  return { search, build, status, setFolders: (f) => (folders = f) }
}

function main({ dir, api, folders, sources }) {
  try {
    setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
  } catch {
    /* öncelik düşürülemedi; yine de çalışır */
  }
  mkdirSync(dir, { recursive: true })
  const embed = embedder(api)
  const work = collection({ file: join(dir, 'banka.db'), folders, embed })
  const aidDir = sources && join(sources, 'ilk-yardim')
  const aid = aidDir && existsSync(aidDir) ? collection({ file: join(dir, 'ilk-yardim.db'), folders: [aidDir], embed }) : null

  // Ansiklopedi büyük; ilk soruda açılır.
  const encyFile = join(dir, 'ansiklopedi.db')
  let ency = null
  const encyclopedia = () => {
    if (ency || !existsSync(encyFile)) return ency
    const db = openEncyclopedia(encyFile, true)
    const store = vectorStore()
    loadLeadVectors(db, store)
    return (ency = { find: encyclopediaSearch(db, store), articles: db.prepare('SELECT COUNT(*) n FROM art').get().n, store })
  }

  /** Sorunun vektörü; model hazır değilse yalnızca kelimeyle aranır. */
  const vecOf = async (query) => (await embed([query], 5000).catch(() => [null]))[0]

  process.on('message', async ({ id, op, args }) => {
    try {
      const reply = (result) => process.send({ id, result })
      if (op === 'search') {
        // Anlam aramasına da karşılıklar eklenir; çok dilli model ikisini birleştirir.
        const wide = [args.query, ...translations(args.query).slice(0, 6)].join(' ; ')
        return reply(work.search({ ...args, vec: await vecOf(wide) }))
      }
      if (op === 'aid') return reply(aid ? aid.search({ ...args, vec: await vecOf(args.query) }) : [])
      if (op === 'ency') {
        const e = encyclopedia()
        return reply(e ? e.find(args.query, e.store.size ? await vecOf(args.query) : null, args.limit) : null)
      }
      if (op === 'status') return reply({ ...work.status(), aid: aid?.status().unique ?? 0, articles: encyclopedia()?.articles ?? 0 })
      if (op === 'build') {
        if (args?.folders) work.setFolders(args.folders)
        void (async () => {
          await aid?.build()
          await work.build()
        })()
        return reply(true)
      }
      throw new Error(`bilinmeyen istek: ${op}`)
    } catch (err) {
      process.send({ id, error: err.message })
    }
  })
  process.on('disconnect', () => process.exit())
}

if (process.send && process.env.CADOR_BANK) main(JSON.parse(process.env.CADOR_BANK))
