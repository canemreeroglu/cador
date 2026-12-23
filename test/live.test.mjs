import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpuPercent, healthScore, createLive } from '../bridge/live.mjs'
import { lookCommand } from '../src/lib/look.ts'

test('işlemci yüzdesi iki okumanın farkından çıkar', () => {
  assert.equal(cpuPercent({ idle: 0, all: 0 }, { idle: 75, all: 100 }), 25)
  assert.equal(cpuPercent({ idle: 5, all: 10 }, { idle: 5, all: 10 }), null)
})

test('sağlık puanını en kötü parça aşağı çeker, bilinmeyen sayılmaz', () => {
  assert.equal(healthScore([{ score: 100 }, { score: 100 }]), 100)
  assert.equal(healthScore([{ score: 100 }, { score: 0 }]), 35)
  assert.equal(healthScore([{ score: 80 }, { score: null }]), 80)
  assert.equal(healthScore([]), null)
})

test('canlı göstergeler makul değer verir', () => {
  const now = createLive()({ online: true, ears: true, brain: false, voiceLocked: false })
  assert.ok(now.ram > 0 && now.ram <= 100 && now.ramTotal > 0)
  assert.equal(now.health.items.find((i) => i.name === 'Yerel beyin').score, 0)
})

test('görünüm komutları tanınır, sorular tanınmaz', () => {
  assert.equal(lookCommand('Hologram moduna geç.'), 'insan')
  assert.equal(lookCommand('küreye dön'), 'kure')
  assert.equal(lookCommand('Klasik görünümü aç'), 'klasik')
  assert.equal(lookCommand('hologram nedir'), null)
  assert.equal(lookCommand('dünya küresi hakkında uzun bir yazı bul ve aç'), null)
})
