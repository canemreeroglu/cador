import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.CADOR_HOME = mkdtempSync(join(tmpdir(), 'cador-yol-'))
process.env.CADOR_SHARE_DIR = process.env.CADOR_HOME
const { sourceFor } = await import('../bridge/local.mjs')
const { cleanTranscript, wav } = await import('../bridge/ears.mjs')

const cases = {
  search_first_aid: ['Kalp krizi geçiren birine ne yapmalıyım?', 'Babam bayıldı ne yapayım', 'Bilinci kapalı ve nefes almıyor', 'Boğazına lokma takıldı', 'Kolu çok kanıyor', 'Çocuk çamaşır suyu içti zehirlendi', 'Deprem anında ne yapmalıyım', 'İşçiyi elektrik çarptı', 'yılan soktu'],
  search_knowledge: ['ACME hakedişinde toplam tutar ne kadar', 'Chiller montajı için sözleşmede ne yazıyor', 'Boru metrajını söyle'],
  search_encyclopedia: ['Mimar Sinan kimdir', 'İstanbul hangi yıl fethedildi', 'Rönesans nedir', 'Osmanlı ne zaman kuruldu', 'Van Gogh hakkında bilgi ver', 'Lozan Antlaşması ne zaman imzalandı'],
  null: ['Okunmamış mailim var mı', 'Yarın takvimimde ne var', 'Sesi yüzde otuza indir', 'Bugün hava nasıl', 'Excel aç', 'Bilgisayarın diskleri ne durumda'],
}
for (const [want, list] of Object.entries(cases))
  test(`yönlendirme: ${want}`, () => {
    for (const q of list) assert.equal(String(sourceFor(q)), want, q)
  })

test('uydurma ve yinelenen yazı ayıklanır, gerçek söz kalır', () => {
  assert.equal(cleanTranscript(' Altyazı M.K.'), '')
  assert.equal(cleanTranscript('[Müzik]'), '')
  assert.equal(cleanTranscript('Bana hatırlat. Bana hatırlat. Bana hatırlat.'), 'Bana hatırlat.')
  assert.equal(cleanTranscript('Hey Cador, bugün hava nasıl?'), 'Hey Cador, bugün hava nasıl?')
  assert.equal(wav(new Float32Array([0, 1, -1])).length, 50)
})

test('belgede olmayan rakam yakalanır, olan rakamın dosyası söylenir', async () => {
  const { groundingNote } = await import('../bridge/local.mjs')
  const ev = '### C:\\is\\WO-1.pdf — sayfa 1 (01.02.2026)\nVALUE 1,234,567.8870 USD\n\n### C:\\is\\Fatura 1.xlsx — sayfa "A" (01.10.2026, 2 kopyası daha var)\nToplam | 222,111.30 | 2026'
  assert.equal(groundingNote('Değeri 1.234.567,89 dolar.', ev), ' Bu rakam şu dosyada geçiyor: WO-1.pdf.')
  assert.equal(groundingNote('WO-1.pdf dosyasına göre 1.234.567,8870 dolar.', ev), '')
  assert.equal(groundingNote('Fatura 222.111,30 dolar.', ev), ' Bu rakam şu dosyada geçiyor: Fatura 1.xlsx.')
  assert.match(groundingNote('Toplam 5.432.198,76 dolar.', ev), /doğrulayamadım/)
  assert.match(groundingNote('Tutar 1 milyon 234 bin 567 dolar.', ev), /WO-1/)
  assert.match(groundingNote('Tutar 3 milyon 210 bin 987 dolar.', ev), /doğrulayamadım/)
  assert.equal(groundingNote('2026 yılında yapılmış.', ev), '')
})
