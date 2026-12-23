import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addDoc, chunks, fold, ftsQuery, fuse, openBank, prune, vanished } from '../bridge/bank-worker.mjs'
import { extract } from '../bridge/bank-extract.mjs'

const dir = mkdtempSync(join(tmpdir(), 'cador-bank-'))

test('Türkçe harf ve ek farkı aramayı bozmaz', () => {
  assert.equal(fold('HAKEDİŞ IŞIĞI'), fold('hakediş ışığı'))
  const b = openBank(join(dir, 'a.db'))
  addDoc(b, 'h1', 'Kule 3 Hakediş', [{ loc: 'sayfa 2', text: 'SOĞUTMA GRUBU montajı için 12 adet chiller hakedişi düzenlenmiştir.' }])
  addDoc(b, 'h2', 'Menü', [{ loc: '', text: 'Öğle yemeğinde mercimek çorbası ve pilav verilecektir.' }])
  b.q.putFile.run('C:\\x\\a.pdf', 1, 1, 'h1', 1)
  const hit = (q) => b.q.match.all(ftsQuery(q)).map((r) => b.q.chunk.get(r.id).hash)
  assert.deepEqual(hit('hakedişte kaç chiller var?'), ['h1'])
  assert.deepEqual(hit('soğutma gruplarının montajı'), ['h1'])
  assert.deepEqual(hit('çorbalar'), ['h2'])
  prune(b)
  assert.deepEqual(hit('çorbalar'), [])
  assert.deepEqual(hit('chiller'), ['h1'])
  b.db.close()
})

test('arama metni FTS söz dizimini bozamaz', () => {
  const b = openBank(join(dir, 'b.db'))
  for (const q of ['" OR *', 'a NEAR( b', "'; DROP TABLE chunks; --", '***']) {
    const m = ftsQuery(q)
    if (m) b.q.match.all(m)
  }
  assert.equal(b.db.prepare('SELECT COUNT(*) n FROM chunks').get().n, 0)
  b.db.close()
})

test('uzun metin parçalanır, parçalar bütün metni kapsar', () => {
  const text = Array.from({ length: 400 }, (_, i) => `Satır ${i} boru montajı`).join('\n')
  const c = chunks([{ loc: 's', text }])
  assert.ok(c.length > 5 && c.every((x) => x.text.length <= 1300))
  for (const i of [0, 57, 199, 399]) assert.ok(c.some((x) => x.text.includes(`Satır ${i} boru`)), String(i))
})

test('sıralama birleştirme ortak sonucu öne alır', () => {
  assert.equal(fuse([1, 2, 3], [9, 2, 8])[0], 2)
})

test('Excel ve Türkçe kodlamalı metin okunur', async () => {
  const X = (await import('xlsx')).default
  const wb = X.utils.book_new()
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Poz', 'Miktar'], ['Çelik boru', 125.5]]), 'Metraj')
  writeFileSync(join(dir, 'm.xlsx'), X.write(wb, { type: 'buffer', bookType: 'xlsx' }))
  assert.deepEqual(await extract(join(dir, 'm.xlsx')), [{ loc: 'sayfa "Metraj"', text: 'Poz | Miktar\nÇelik boru | 125.5' }])
  writeFileSync(join(dir, 'e.txt'), Buffer.from([0xde, 0x61, 0x6e, 0x74, 0x69, 0x79, 0x65])) // "Şantiye", windows-1254
  assert.equal((await extract(join(dir, 'e.txt')))[0].text, 'Şantiye')
})

test('ayar hatası ya da sökülmüş disk dizini silemez', () => {
  const many = Array.from({ length: 100 }, (_, i) => `C:\\is\\${i}.pdf`)
  const is = ['C:\\is']
  assert.deepEqual(vanished(many, 100, [], []), { gone: [], held: 100 }) // klasör listesi boş
  assert.deepEqual(vanished(many, 100, is, []).gone, []) // klasör yerinde değil
  assert.deepEqual(vanished(many, 100, is, is), { gone: [], held: 100 }) // hepsi birden kayıp
  assert.deepEqual(vanished(many.slice(0, 3), 100, is, is), { gone: many.slice(0, 3), held: 0 }) // üç dosya silinmiş
})

test('Türkçe soru İngilizce belgeyi terim karşılığıyla bulur', async () => {
  const { translations, ftsPhrases } = await import('../bridge/bank-text.mjs')
  const b = openBank(join(dir, 't.db'))
  addDoc(b, 'wo', 'WO-ACME-11', [{ loc: 'sayfa 1', text: 'WORK ORDER for ACME Construction. VALUE 1,234,567.8870 USD in total for the works.' }])
  addDoc(b, 'x', 'Diğer', [{ loc: '', text: 'The order of the works at the site office was discussed in detail.' }])
  const q = ftsPhrases(translations('ACME iş emrinin değeri ne kadar?')).join(' OR ')
  assert.equal(b.q.chunk.get(b.q.match.all(q)[0].id).hash, 'wo')
  b.db.close()
})
