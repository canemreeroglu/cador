import { LOCAL_DIR } from './paths.mjs'
import { fork } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Bilgi bankasının köprüdeki ucu: süreci başlatır, soruları ona iletir.
 * Asıl iş bank-worker.mjs'dedir.
 */

const LOCAL = LOCAL_DIR
const DIR = process.env.CADOR_BANK_DIR ?? join(LOCAL, 'bilgi-bankasi')
const AGAIN_MS = 6 * 60 * 60_000

let child = null
let seq = 0
let setup = null
const waiting = new Map()

function call(op, args, timeoutMs = 20_000) {
  if (!setup) return Promise.reject(new Error('bilgi bankası kapalı'))
  if (!child) spawnWorker()
  return new Promise((resolve, reject) => {
    const id = ++seq
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(new Error('bilgi bankası yanıt vermedi'))
    }, timeoutMs)
    waiting.set(id, { resolve, reject, timer })
    child.send({ id, op, args })
  })
}

function spawnWorker() {
  child = fork(fileURLToPath(new URL('./bank-worker.mjs', import.meta.url)), {
    env: { ...process.env, CADOR_BANK: JSON.stringify({ dir: DIR, api: setup.api, folders: setup.folders(), sources: join(LOCAL, 'kaynaklar') }) },
    execArgv: ['--no-warnings'],
  })
  child.on('message', ({ id, result, error }) => {
    const w = waiting.get(id)
    if (!w) return
    waiting.delete(id)
    clearTimeout(w.timer)
    if (error) w.reject(new Error(error))
    else w.resolve(result)
  })
  child.once('exit', () => {
    child = null
    for (const w of waiting.values()) {
      clearTimeout(w.timer)
      w.reject(new Error('bilgi bankası kapandı'))
    }
    waiting.clear()
  })
}

/** @param {{ api: string, folders: () => string[], brain: () => Promise<void> }} options */
export function startBank(options) {
  if (process.env.CADOR_BANK_OFF === '1' || !existsSync(LOCAL)) return
  setup = options
  setTimeout(refreshBank, 45_000).unref()
  setInterval(refreshBank, AGAIN_MS).unref()
}

/** Yeni ve değişen belgeleri dizine ekler. */
export async function refreshBank() {
  if (!setup) return
  await setup.brain().catch(() => {})
  await call('build', { folders: setup.folders() }).catch((err) => console.warn(`[cador] bilgi bankası: ${err.message}`))
}

async function ask(op, args) {
  if (!setup) throw new Error('bilgi bankası kapalı')
  // Model hazır değilse kelime araması yine çalışır.
  await Promise.race([setup.brain().catch(() => {}), new Promise((r) => setTimeout(r, 3000))])
  return call(op, args)
}
export const searchBank = (args) => ask('search', args)
export const searchAid = (args) => ask('aid', args)
export const searchEncyclopedia = (args) => ask('ency', args)
export const bankStatus = () => call('status')
process.once('exit', () => child?.kill())
