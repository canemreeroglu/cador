import { DatabaseSync } from 'node:sqlite'
import { fold, ftsQuery, fuse } from './bank-text.mjs'
import { DIM } from './vectors.mjs'

/**
 * Çevrimdışı ansiklopedi: Türkçe Vikipedi'nin düz metni.
 *
 * Kelime dizini bütün maddeleri kapsar; anlam dizini, en çok bağlantı alan
 * maddelerin giriş bölümlerini. scripts/ansiklopedi-kur.mjs doldurur.
 */

export function openEncyclopedia(file, readOnly = false) {
  const db = new DatabaseSync(file, { readOnly })
  db.exec('PRAGMA busy_timeout=15000')
  if (!readOnly) {
    db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS art(id INTEGER PRIMARY KEY, title TEXT, links INTEGER, at TEXT, vec BLOB);
      CREATE TABLE IF NOT EXISTS part(id INTEGER PRIMARY KEY, art INTEGER, n INTEGER, text TEXT);
      CREATE INDEX IF NOT EXISTS part_art ON part(art, n);
      CREATE VIRTUAL TABLE IF NOT EXISTS pfts USING fts5(title, body, content='', columnsize=1);
      CREATE VIRTUAL TABLE IF NOT EXISTS tfts USING fts5(names, content='');
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
    `)
  }
  return db
}

/** Soru kalıpları: aranan şey değil, sorma biçimi. */
const ASKING = new Set(
  ('kim kimdir kimdi kimin nedir neydi ne nasil neden nicin hangi kac nerede neresi nereye zaman yil yili yilinda tarih tarihte hakkinda bilgi ver verir ' +
    'misin anlat anlatir soyle acikla ozetle kisaca bana bir ve ile icin bu su o mi mu olan en daha cok gibi oldu olmustur eder etti etmis edildi yapti yapmis').split(' '),
)
export const topicWords = (q) => (fold(q).match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !ASKING.has(w))

/** Başlıkların düzleştirilmiş hâli; "Mimar Sinan kimdir" doğrudan maddesini bulsun. */
export function buildAliases(db) {
  db.exec('CREATE TABLE IF NOT EXISTS alias(name TEXT, art INTEGER)')
  if (db.prepare('SELECT COUNT(*) n FROM alias').get().n >= db.prepare('SELECT COUNT(*) n FROM art').get().n) return
  const put = db.prepare('INSERT INTO alias VALUES(?,?)')
  const rows = db.prepare('SELECT id, title FROM art').all()
  db.exec('BEGIN; DELETE FROM alias')
  // Parantezli açıklama ada dahil değildir: "Kırmızı (roman)" -> "kirmizi".
  for (const r of rows) put.run((fold(r.title.replace(/\s*\([^)]*\)\s*$/, '')).match(/[\p{L}\p{N}]+/gu) ?? []).join(' '), r.id)
  db.exec('COMMIT; CREATE INDEX IF NOT EXISTS alias_name ON alias(name)')
}

export function encyclopediaSearch(db, store) {
  const hasAlias = db.prepare("SELECT 1 FROM sqlite_master WHERE name='alias'").get()
  const exact = hasAlias && db.prepare('SELECT x.art, a.links FROM alias x JOIN art a ON a.id=x.art WHERE x.name=? ORDER BY a.links DESC LIMIT 2')
  /** Sorudaki en uzun kelime öbeğinden başlayarak başlık olarak geçen maddeler. */
  const titled = (words) => {
    const out = []
    if (!exact) return out
    for (let n = Math.min(5, words.length); n >= 1; n--)
      for (let i = 0; i + n <= words.length; i++) for (const r of exact.all(words.slice(i, i + n).join(' '))) if (!out.includes(r.art)) out.push(r.art)
    return out.slice(0, 6)
  }
  const byBody = db.prepare(
    'SELECT p.id, p.art, bm25(pfts, 6.0, 1.0) - 0.6*ln(1+a.links) AS s FROM pfts JOIN part p ON p.id=pfts.rowid JOIN art a ON a.id=p.art WHERE pfts MATCH ? ORDER BY s LIMIT 40',
  )
  const byName = db.prepare(
    'SELECT a.id AS art, bm25(tfts) - 0.8*ln(1+a.links) AS s FROM tfts JOIN art a ON a.id=tfts.rowid WHERE tfts MATCH ? ORDER BY s LIMIT 12',
  )
  const part = db.prepare('SELECT p.text, a.title, a.at FROM part p JOIN art a ON a.id=p.art WHERE p.art=? AND p.n=?')
  const nOf = db.prepare('SELECT n FROM part WHERE id=?')
  return (query, vec, limit = 5) => {
    const words = topicWords(query)
    const all = ftsQuery(words.join(' ') || query)
    if (!all) return []
    // Önce bütün kelimeleri içerenler; yeterli değilse herhangi biri.
    const strict = all.replaceAll(' OR ', ' AND ')
    let body = byBody.all(strict)
    if (body.length < 8) body = body.concat(byBody.all(all))
    let names = byName.all(strict)
    if (!names.length) names = byName.all(all)
    const best = new Map()
    for (const r of body) if (!best.has(r.art)) best.set(r.art, nOf.get(r.id).n)
    const near = vec && store?.size ? store.nearest(vec, 30) : []
    const out = []
    const direct = titled(words)
    for (const art of fuse(direct, direct, [...best.keys()], names.map((r) => r.art), near, near)) {
      const hitAt = best.get(art) ?? 0
      const lead = part.get(art, 0)
      if (!lead) continue
      const more = hitAt > 0 ? part.get(art, hitAt) : null
      out.push({ title: lead.title, at: lead.at, text: more ? `${lead.text.slice(0, 500)}\n[...]\n${more.text}` : lead.text })
      if (out.length >= limit) break
    }
    return out
  }
}

export function loadLeadVectors(db, store) {
  for (const r of db.prepare('SELECT id, vec FROM art WHERE vec IS NOT NULL').iterate())
    if (r.vec.byteLength === DIM) store.push(r.id, new Int8Array(r.vec.buffer, r.vec.byteOffset, DIM))
}

export const foldNames = (title, redirects) => fold([title, ...redirects].join(' ; ')).slice(0, 2000)
