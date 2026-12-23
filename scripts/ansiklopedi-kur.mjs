/**
 * Vikipedi dökümünü (cirrus_search_index, *.json.bz2) çevrimdışı ansiklopediye
 * çevirir. Yarım kalırsa aynı komut kaldığı dosyadan sürer.
 *
 *   node scripts/ansiklopedi-kur.mjs <döküm klasörü> <ansiklopedi.db>
 *
 * Metin: Vikipedi katkıcıları, CC BY-SA 4.0.
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { chunks, fold } from '../bridge/bank-text.mjs'
import { foldNames, openEncyclopedia } from '../bridge/encyclopedia.mjs'

const [dir, out] = process.argv.slice(2)
const db = openEncyclopedia(out)
const q = {
  art: db.prepare('INSERT OR IGNORE INTO art(id,title,links,at) VALUES(?,?,?,?)'),
  part: db.prepare('INSERT INTO part(art,n,text) VALUES(?,?,?)'),
  pfts: db.prepare('INSERT INTO pfts(rowid,title,body) VALUES(?,?,?)'),
  tfts: db.prepare('INSERT INTO tfts(rowid,names) VALUES(?,?)'),
  get: db.prepare('SELECT v FROM meta WHERE k=?'),
  set: db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)'),
}
// Bkz. bank-worker.mjs: FTS5'in büyük iç satır numaraları.
for (const k of ['art', 'part', 'pfts', 'tfts', 'set']) q[k].setReadBigInts(true)
const bzip = ['C:\\Program Files\\Git\\ucrt64\\bin\\bzip2.exe', 'C:\\Program Files\\Git\\usr\\bin\\bzip2.exe', '/usr/bin/bzip2'].find(existsSync)
let n = 0
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json.bz2')).sort()) {
  if (q.get.get(f)) continue
  const p = spawn(bzip, ['-dc', join(dir, f)], { stdio: ['ignore', 'pipe', 'inherit'] })
  const ended = new Promise((r) => p.once('close', r))
  db.exec('BEGIN')
  for await (const line of createInterface({ input: p.stdout, crlfDelay: Infinity })) {
    if (line.startsWith('{"index"')) continue
    let d
    try {
      d = JSON.parse(line)
    } catch {
      continue
    }
    if (d.namespace !== 0 || !d.title || (d.text?.length ?? 0) < 150) continue
    // Anlam ayrımı sayfaları yalnızca bağlantı listesidir.
    if ((d.category ?? []).some((c) => /anlam ayr/i.test(c))) continue
    if (!q.art.run(d.page_id, d.title, d.incoming_links ?? 0, (d.timestamp ?? '').slice(0, 10)).changes) continue
    const title = fold(d.title)
    chunks([{ loc: '', text: d.text }], 40).forEach((c, i) => {
      const { lastInsertRowid } = q.part.run(d.page_id, i, c.text)
      q.pfts.run(lastInsertRowid, title, fold(c.text))
    })
    q.tfts.run(d.page_id, foldNames(d.title, (d.redirect ?? []).map((r) => r.title ?? '')))
    if (++n % 20000 === 0) {
      db.exec('COMMIT; BEGIN')
      console.log(new Date().toLocaleTimeString('tr-TR'), f, n)
    }
  }
  const code = await ended
  if (code !== 0) {
    db.exec('ROLLBACK')
    throw new Error(`${f} açılamadı (${code})`)
  }
  q.set.run(f, 'tamam')
  db.exec('COMMIT')
  console.log(f, 'tamam', n)
}
db.exec("INSERT INTO pfts(pfts) VALUES('optimize'); INSERT INTO tfts(tfts) VALUES('optimize'); PRAGMA wal_checkpoint(TRUNCATE)")
console.log('madde', db.prepare('SELECT COUNT(*) n FROM art').get().n, 'bölüm', db.prepare('SELECT COUNT(*) n FROM part').get().n)
