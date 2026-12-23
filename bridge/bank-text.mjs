/** Bilgi bankası ve ansiklopedinin ortak metin işlevleri. */

const CHUNK = 1300
const OVERLAP = 150
const MAX_CHUNKS = 150

/** Türkçe harfleri ve aksanları düzleştirir: "Hakediş" = "HAKEDIS" = "hakedis". */
export const fold = (s) => s.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFKD').replace(/\p{M}/gu, '')

/** Paragraf ve satır sınırlarına uyan parçalar. */
export function chunks(parts, max = MAX_CHUNKS) {
  const out = []
  for (const { loc, text } of parts) {
    for (let at = 0; at < text.length && out.length < max; ) {
      let end = Math.min(text.length, at + CHUNK)
      if (end < text.length) {
        const nl = Math.max(text.lastIndexOf('\n', end), text.lastIndexOf('. ', end))
        if (nl > at + CHUNK / 2) end = nl + 1
      }
      const piece = text.slice(at, end).trim()
      // Harf ve rakam içermeyen parça (çizgi, nokta) bilgi değildir.
      if ((piece.match(/[\p{L}\p{N}]/gu)?.length ?? 0) > 20) out.push({ loc, text: piece })
      if (end >= text.length) break
      at = end - OVERLAP
    }
  }
  return out
}

/** Soru kelimelerini ekleri kesilmiş önek aramasına çevirir. */
export function ftsQuery(q) {
  const stop = new Set('bir ve ile icin bu su o ne nedir nasil hangi kac var mi mu misin bana benim en son olan gibi kadar daha cok soyle goster bul dosya belge'.split(' '))
  const words = [...new Set(fold(q).match(/[\p{L}\p{N}]+/gu) ?? [])].filter((w) => w.length > 1 && !stop.has(w)).slice(0, 12)
  return words.map((w) => (/\d/.test(w) || w.length < 5 ? `"${w}"*` : `"${w.slice(0, Math.max(5, w.length - 3))}"*`)).join(' OR ')
}

/** İki sıralamayı birleştirir (reciprocal rank fusion). */
export function fuse(...lists) {
  const score = new Map()
  for (const list of lists) list.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (30 + i)))
  return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}

/**
 * Meslek terimlerinin belgelerdeki karşılıkları. Kullanıcı Türkçe soruyor,
 * belgelerin çoğu İngilizce ya da Rusça.
 */
const TERMS = [
  [/i[sş] emr/, ['work order', 'WO']],
  [/sipari[sş]/, ['purchase order', 'PO', 'заказ']],
  [/hakedi[sş]/, ['IPC', 'progress payment', 'invoice', 'акт выполненных работ']],
  [/ke[sş]if|metraj/, ['BOQ', 'bill of quantity', 'ведомость объемов']],
  [/s[oö]zle[sş]me/, ['contract', 'agreement', 'договор']],
  [/fatura/, ['invoice', 'счет']],
  [/teklif/, ['proposal', 'quotation', 'offer']],
  [/birim fiyat/, ['unit price', 'unit rate']],
  [/toplam (tutar|bedel|de[gğ]er)|tutar[ıi]?\b|de[gğ]eri?\b|bedel/, ['value', 'total amount', 'grand total']],
  [/so[gğ]utma grub/, ['chiller', 'чиллер']],
  [/so[gğ]utma suyu/, ['chilled water', 'охлажденной воды']],
  [/yal[ıi]t[ıi]m|izolasyon/, ['insulation', 'изоляция']],
  [/boru/, ['pipe', 'труба']],
  [/vana/, ['valve', 'клапан']],
  [/pompa/, ['pump', 'насос']],
  [/klima santral/, ['AHU', 'air handling unit']],
  [/jenerat[oö]r/, ['generator', 'DG set', 'ДГУ']],
  [/kablo/, ['cable', 'кабель']],
  [/havaland[ıi]rma/, ['ventilation', 'вентиляция']],
  [/yang[ıi]n/, ['fire', 'пожар']],
  [/[sş]artname/, ['specification', 'техническое задание']],
  [/teslim/, ['delivery', 'handover', 'поставка']],
  [/montaj/, ['installation', 'монтаж']],
  [/kesinti|avans/, ['deduction', 'advance']],
  [/ek i[sş]|ilave i[sş]/, ['variation', 'change order']],
]
export function translations(query) {
  const q = query.toLocaleLowerCase('tr')
  return TERMS.filter(([re]) => re.test(q)).flatMap(([, words]) => words)
}

/** Çeviriler öbek olarak aranır: "work order" iki ayrı kelime değildir. */
export function ftsPhrases(phrases) {
  return phrases.map((p) => `"${(fold(p).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')}"`).filter((p) => p.length > 3)
}
