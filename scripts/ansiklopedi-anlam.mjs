/**
 * Ansiklopedinin anlam dizini: en çok bağlantı alan maddelerin girişleri.
 * Yarım kalırsa kaldığı yerden sürer.
 *
 *   node scripts/ansiklopedi-anlam.mjs <ansiklopedi.db> <madde sayısı> <ollama adresi>
 */
import { buildAliases, openEncyclopedia } from '../bridge/encyclopedia.mjs'
import { embedder } from '../bridge/vectors.mjs'

const [file, want, api] = process.argv.slice(2)
const db = openEncyclopedia(file)
buildAliases(db)
const embed = embedder(api)
const list = db
  .prepare('SELECT a.id, a.title, p.text FROM (SELECT id, title, vec, links FROM art ORDER BY links DESC LIMIT ?) a JOIN part p ON p.art=a.id AND p.n=0 WHERE a.vec IS NULL ORDER BY a.links DESC')
  .all(Number(want))
const put = db.prepare('UPDATE art SET vec=? WHERE id=?')
const t0 = Date.now()
let misses = 0
for (let i = 0; i < list.length; ) {
  const rows = list.slice(i, i + 48)
  try {
    const vecs = await embed(rows.map((r) => `${r.title}\n${r.text.slice(0, 600)}`), 120_000)
    db.exec('BEGIN')
    rows.forEach((r, k) => put.run(new Uint8Array(vecs[k].buffer), r.id))
    db.exec('COMMIT')
    i += rows.length
    misses = 0
  } catch (err) {
    console.log(err.message)
    if (++misses > 10) throw err
    await new Promise((r) => setTimeout(r, 5000))
  }
  if (i % 4800 === 0) console.log(new Date().toLocaleTimeString('tr-TR'), i, '/', list.length, Math.round((i / (Date.now() - t0)) * 1000), 'madde/sn')
}
console.log('bitti', db.prepare('SELECT COUNT(*) n FROM art WHERE vec IS NOT NULL').get().n)
