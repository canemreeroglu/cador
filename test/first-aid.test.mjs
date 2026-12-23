import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.CADOR_HOME = process.env.CADOR_SHARE_DIR = mkdtempSync(join(tmpdir(), 'cador-acil-'))
const { CARDS, cardFor, cardText, emergencyNumbers, speakCard } = await import('../bridge/first-aid-cards.mjs')
const { sourceFor, localAsk } = await import('../bridge/local.mjs')

const cases = {
  'kalp-durmasi': ['Adam yerde yatıyor nefes almıyor', 'kalp masajı nasıl yapılır', 'bilinci kapalı ne yapayım', 'tepki vermiyor'],
  'cocuk-kalp': ['Çocuğum nefes almıyor', 'bebek nefes almıyor'],
  'bebek-tikanma': ['Bebeğin boğazına bir şey kaçtı', 'bebek boğuluyor'],
  tikanma: ['Boğazına lokma takıldı', 'yemek yerken tıkandı', 'heimlich manevrası'],
  'kalp-krizi': ['Kalp krizi geçiren birine ne yapmalıyım', 'Göğsümde şiddetli ağrı var'],
  inme: ['Babamın yüzü kaydı', 'felç geçiriyor galiba', 'kolu tutmuyor konuşması bozuldu'],
  kanama: ['Kolu çok kanıyor', 'işçinin parmağı koptu', 'turnike nasıl yapılır'],
  'burun-kanamasi': ['burun kanaması nasıl durdurulur', 'burnu kanıyor'],
  'atesli-havale': ['Çocuk havale geçiriyor', 'ateşli havale'],
  nobet: ['Sara nöbeti geçiriyor', 'epilepsi krizi'],
  elektrik: ['İşçiyi elektrik çarptı', 'akıma kapıldı'],
  yanik: ['Eline kaynar su döküldü', 'yanık ilk yardım', 'kolu yandı'],
  gaz: ['karbonmonoksit zehirlenmesi', 'evde gaz kokusu var'],
  zehirlenme: ['çocuk çamaşır suyu içti', 'mantardan zehirlendi'],
  'alerjik-sok': ['alerjik şok geçiriyor', 'arı soktu yüzü çok şişti'],
  yilan: ['yılan soktu'],
  'akrep-ari': ['akrep soktu', 'arı soktu'],
  isirik: ['köpek ısırdı'],
  'sicak-carpmasi': ['güneş çarpması', 'sıcak çarptı'],
  donma: ['hipotermi', 'parmakları dondu'],
  'suda-bogulma': ['havuzda boğuldu'],
  kirik: ['bacağı kırıldı', 'ayağını burktu burkulma'],
  kaza: ['iskeleden düştü', 'trafik kazası oldu', 'başını çarptı'],
  seker: ['şekeri düştü'],
  bayilma: ['Annem bayıldı'],
  enkaz: ['enkaz altında kaldım'],
  deprem: ['deprem anında ne yapmalıyım'],
  yangin: ['yangın çıktı'],
}
for (const [id, list] of Object.entries(cases))
  test(`kart: ${id}`, () => {
    for (const q of list) {
      assert.equal(cardFor(q)?.id, id, q)
      assert.equal(sourceFor(q), 'search_first_aid', `yönlendirme: ${q}`)
    }
  })

test('gündelik sözler acil sayılmaz', () => {
  for (const q of ['bilgisayar ekranı dondu', 'hakedişte kırık boru montajı kaç adet', 'telefonun ekranı kırıldı', 'son deprem nerede oldu', 'toplantıyı hatırlat', 'boru donma ısıtma kablosu metrajı', 'yangın dolabı kaç adet', 'sprinkler yangın tesisatı şartnamesi', 'ışıklar yandı mı', 'elektrik işleri hakedişi', 'gaz söndürme sistemi'])
    assert.notEqual(sourceFor(q), 'search_first_aid', q)
})

test('kartlar eksiksiz, numara ülkeye göre', () => {
  assert.equal(new Set(CARDS.map((c) => c.id)).size, CARDS.length)
  for (const c of CARDS) {
    assert.ok(c.steps.length >= 3, c.id)
    assert.doesNotMatch(speakCard(c) + cardText(c), /[{}]|undefined/)
    if (!c.calm) assert.match(speakCard(c), /^Hemen 112/)
  }
  assert.match(emergencyNumbers('Asia/Tashkent', '').call, /103/)
  assert.match(emergencyNumbers('Europe/Istanbul', '').gas, /187/)
  assert.doesNotMatch(emergencyNumbers('Asia/Tashkent', '').gas, /187/)
})

test('internetsiz modda kart, modele hiç sorulmadan aynen okunur', async () => {
  let said = ''
  const r = await localAsk('Adam yere yığıldı nefes almıyor', [], { onText: (t) => (said += t), onTool() {} })
  assert.equal(r, said)
  assert.equal(r, speakCard(CARDS.find((c) => c.id === 'kalp-durmasi')))
})
