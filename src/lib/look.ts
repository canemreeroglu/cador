/** Ortadaki görünüm: sinir küresi, insansı hologram ya da eski reaktör. */
export type Look = 'kure' | 'insan' | 'klasik'
export const LOOKS: Look[] = ['kure', 'insan', 'klasik']
export const LOOK_NAMES: Record<Look, string> = { kure: 'Küre', insan: 'Hologram', klasik: 'Klasik' }

const KEY = 'cador.gorunum'
export function savedLook(): Look {
  const v = localStorage.getItem(KEY) as Look | null
  return v && LOOKS.includes(v) ? v : 'kure'
}
export function saveLook(look: Look) {
  localStorage.setItem(KEY, look)
}

/**
 * "Hologram moduna geç", "küreye dön", "klasik görünüm": modele sormadan yapılır.
 * Yalnızca kısa ve açık bir komutsa; "hologram nedir" bir sorudur.
 */
export function lookCommand(said: string): Look | null {
  const t = said.toLocaleLowerCase('tr').replace(/[.!?,]/g, ' ').trim()
  if (t.split(/\s+/).length > 6) return null
  if (!/(?:mod|görünüm)\p{L}*|(?:geç|dön|aç|yap)(?:$|\s)/u.test(t)) return null
  if (/insan|hologram/u.test(t)) return 'insan'
  if (/küre/u.test(t)) return 'kure'
  if (/klasik|eski görünüm/u.test(t)) return 'klasik'
  return null
}
