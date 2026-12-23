import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Gerçek ~/.cador klasörüne dokunmasın.
const home = mkdtempSync(join(tmpdir(), 'cador-voice-'))
process.env.USERPROFILE = process.env.HOME = home
mkdirSync(join(home, '.cador'))
writeFileSync(join(home, '.cador', 'voice-profile.json'), '{bozuk')
const v = await import('../bridge/voiceid.mjs')

const person = (axis, wobble) => {
  const x = new Array(16).fill(0.02)
  x[axis] = 1
  x[8 + (wobble % 8)] += 0.35
  return v.unit(x)
}

test('bozuk ses profili kapıyı açmaz, kapatır', async () => {
  const r = await v.verify(new Float32Array(16000))
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'profil-bozuk')
})

test('sahibinin yeni örneği eşiği geçer, yabancınınki geçmez', () => {
  const { profile } = v.buildProfile([0, 1, 2, 3, 4, 5].map((i) => person(0, i)))
  assert.ok(v.scoreAgainst(profile, person(0, 6)) > profile.threshold)
  assert.ok(v.scoreAgainst(profile, person(3, 6)) < profile.threshold - 0.03)
})

test('kayda karışan ikinci kişi yakalanır', () => {
  const r = v.buildProfile([0, 1, 2, 3, 4].map((i) => person(0, i)).concat([person(5, 1)]))
  assert.ok(r.error)
  assert.deepEqual(r.odd, [5])
})

test('az örnekle profil kurulmaz', () => {
  assert.ok(v.buildProfile([person(0, 1), person(0, 2)]).error)
})

test('sessizlik konuşma sayılmaz, konuşma kısmı korunur', () => {
  assert.equal(v.voiced(new Float32Array(32000)).length, 0)
  const pcm = new Float32Array(48000)
  for (let i = 16000; i < 32000; i++) pcm[i] = 0.3 * Math.sin(i * 0.1)
  const n = v.voiced(pcm).length / 16000
  assert.ok(n > 0.95 && n < 1.2, String(n))
})
