import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// hands.ts tarayıcı ister; yalnızca saf durum makinesini alıp sınarız.
const src = readFileSync(new URL('../src/lib/gestureCommands.ts', import.meta.url), 'utf8')
  .replace(/^import .*$/m, 'const hands = [], WRIST = 0; type Gesture = string')
const { makeHoldDetector } = await import(
  'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(src, { mode: 'strip' }))
)
const run = (frames) => {
  const fired = []
  const step = makeHoldDetector((g) => fired.push(g))
  let t = 0
  for (const [gesture, ms, extra] of frames)
    for (const end = t + ms; t < end; t += 80)
      step(gesture ? [{ gesture, upright: true, near: true, ...extra }] : [], t)
  return fired
}

test('tutulan avuç ve yumruk birer kez sayılır', () => {
  assert.deepEqual(run([['open', 3000], [null, 300], ['fist', 3000]]), ['open', 'fist'])
})
test('kısa duruş, uzak el ve yan duran el sayılmaz', () => {
  assert.deepEqual(run([['open', 700], ['fist', 900]]), [])
  assert.deepEqual(run([['open', 3000, { near: false }]]), [])
  assert.deepEqual(run([['fist', 3000, { upright: false }]]), [])
})
test('pencereyi bırakmak için açılan el komut değildir', () => {
  assert.deepEqual(run([['pinch', 500], ['open', 1300]]), [])
})
