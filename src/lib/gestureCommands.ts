import { hands, WRIST, type Gesture } from './hands'

/**
 * El hareketi komutları.
 *
 * hands.ts eli bir imleç olarak izler (işaret et, tut, kaydır). Burası onun
 * üstüne iki komut ekler; ikisi de bilerek bekletilir, çünkü masada duran bir
 * el sürekli şekil değiştirir ve anlık bir okuma komut sayılmamalıdır:
 *
 *   açık avuç, 1 sn    -> uyuyorsa dinler, konuşuyorsa susar
 *   yumruk, 1,2 sn     -> beklemeye geçer
 */

const HOLD: Partial<Record<Gesture, number>> = { open: 1000, fist: 1200 }
/** Bir pencereyi bırakırken açılan el komut değildir. */
const AFTER_PINCH_MS = 1500
/** El bu kadar büyük görünmüyorsa kameraya gösterilmiyordur. */
const MIN_SPAN = 0.1

export const diag = { fired: '', firedAt: 0, holding: '' }
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__gestures = diag
}

type Seen = { gesture: Gesture; upright: boolean; near: boolean }

/** Zamanı dışarıdan alan saf durum makinesi; böylece kamerasız sınanabilir. */
export function makeHoldDetector(fire: (g: 'open' | 'fist') => void) {
  let pose: Gesture = 'none'
  let since = 0
  let done = false
  let pinchAt = -Infinity
  return (seen: Seen[], now: number) => {
    if (seen.some((h) => h.gesture === 'pinch')) pinchAt = now
    // İki el birden görünüyorsa kullanıcı pencere boyutlandırıyordur.
    const h = seen.length === 1 ? seen[0] : null
    const g = h && h.upright && h.near && now - pinchAt > AFTER_PINCH_MS ? h.gesture : 'none'
    if (g !== pose) {
      pose = g
      since = now
      done = false
    }
    const need = HOLD[pose]
    diag.holding = need && !done ? pose : ''
    if (!need || done || now - since < need) return
    done = true // aynı duruş yalnızca bir kez sayılır; el değişmeden yinelenmez
    diag.fired = pose
    diag.firedAt = Date.now()
    fire(pose as 'open' | 'fist')
  }
}

export function startGestureCommands(fire: (g: 'open' | 'fist') => void): () => void {
  const step = makeHoldDetector(fire)
  const id = setInterval(() => {
    step(
      hands.map((h) => ({
        gesture: h.gesture,
        upright: h.points[9].y < h.points[WRIST].y - h.span * 0.5,
        near: h.span > window.innerHeight * MIN_SPAN,
      })),
      performance.now(),
    )
  }, 80)
  return () => clearInterval(id)
}
