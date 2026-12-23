import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.USERPROFILE = process.env.HOME = mkdtempSync(join(tmpdir(), 'cador-agents-'))
const { AGENT_IDS, AGENT_LIST } = await import('../bridge/agent-list.mjs')
const { AGENTS } = await import('../bridge/agents.mjs')
const { cadorDashboard } = await import('../bridge/cador.mjs')

test('yedi ajan var ve hepsinin uzmanlığı farklı', () => {
  assert.equal(AGENT_IDS.length, 7)
  assert.equal(new Set(AGENT_LIST.map((a) => a.specialty)).size, 7)
  assert.ok(AGENT_IDS.includes('meslek') && AGENT_IDS.includes('borsa'))
})

test('zamanlayıcıdaki ajanlar listeyle aynı sırada', () => {
  assert.deepEqual([...AGENTS.map((a) => a.id), 'sistem'], AGENT_IDS)
  for (const a of AGENTS) assert.ok(a.role && a.task && a.minutes > 0, a.id)
})

test('panel yedi kart gösterir', () => {
  assert.deepEqual(cadorDashboard().agents.map((a) => a.id), AGENT_IDS)
})
