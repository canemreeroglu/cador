import { BRIDGE_HTTP_URL } from '../config'
import { getMic } from './audio'
import { useStore } from '../store'

/**
 * Ses kilidi — sayfa tarafı.
 *
 * Konuşma tanıyıcı yalnızca metin verir; kimin konuştuğunu söylemez. Bu yüzden
 * aynı mikrofonun son 20 saniyesi burada, bellekte tutulur. Bir söz geldiğinde
 * ona karşılık gelen ses dilimi köprüye (bu bilgisayardaki 127.0.0.1) gönderilir
 * ve orada sahibinin ses iziyle karşılaştırılır.
 *
 * Doğrulama yapılamıyorsa yanıt "hayır"dır.
 */

const RATE = 16000
const SECONDS = 20
/**
 * Aynı mikrofonun iki kaydı.
 *
 * Ölçümde kim olduğunu tanımak ham sesle, ne dediğini tanımak gürültüsü
 * temizlenmiş (RNNoise) sesle daha iyi çıktı; bu yüzden ikisi ayrı tutulur.
 */
type Tape = { ring: Float32Array; written: number; at: number }
const tape = (): Tape => ({ ring: new Float32Array(RATE * SECONDS), written: 0, at: 0 })
const raw = tape()
const clean = tape()
let starting: Promise<void> | null = null
let ctx: AudioContext | null = null

export type VoiceStatus = { enrolled: boolean; locked: boolean; threshold: number | null; broken: boolean }
export type Verdict = { ok: boolean; score: number; need?: number; seconds?: number; reason: string }

export const diag = {
  tapping: false,
  denoising: false,
  checks: 0,
  accepted: 0,
  rejected: 0,
  last: null as Verdict | null,
  ms: 0,
  lastError: '',
}
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__voiceid = diag
}

function write(t: Tape, chunk: Float32Array) {
  for (let i = 0; i < chunk.length; i++) t.ring[(t.written + i) % t.ring.length] = chunk[i]
  t.written += chunk.length
  t.at = performance.now()
}

/**
 * RNNoise 48 kHz ister; kendi ses bağlamında çalışır ve çıkışı 16 kHz'e iner.
 * Ölçüm (kelime hatası, ham -> temiz): fan %14 -> %8, ofis konuşması %33 -> %21.
 */
async function startDenoiser(stream: MediaStream, tap: (c: AudioContext, t: Tape, step: number) => AudioWorkletNode) {
  const [{ RnnoiseWorkletNode, loadRnnoise }, wasm, simd, worklet] = await Promise.all([
    import('@sapphi-red/web-noise-suppressor'),
    import('@sapphi-red/web-noise-suppressor/rnnoise.wasm?url'),
    import('@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url'),
    import('@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url'),
  ])
  const c = new AudioContext({ sampleRate: 48000 })
  await c.resume()
  await Promise.all([c.audioWorklet.addModule('/pcm-worklet.js'), c.audioWorklet.addModule(worklet.default)])
  const filter = new RnnoiseWorkletNode(c, { maxChannels: 1, wasmBinary: await loadRnnoise({ url: wasm.default, simdUrl: simd.default }) })
  // 16 kHz'e inmeden önce 7 kHz üstü süzülür; yoksa tiz sesler katlanır.
  const low = [0.54, 1.31].map((Q) => new BiquadFilterNode(c, { type: 'lowpass', frequency: 7000, Q }))
  c.createMediaStreamSource(stream).connect(filter).connect(low[0]).connect(low[1]).connect(tap(c, clean, RATE === 16000 ? 3 : 1))
  diag.denoising = true
}

/** Mikrofonu halka belleğe bağlar. Birden çok kez çağrılabilir. */
export function startTap(): Promise<void> {
  starting ??= (async () => {
    const stream = await getMic()
    ctx = new AudioContext({ sampleRate: RATE })
    await ctx.resume()
    await ctx.audioWorklet.addModule('/pcm-worklet.js')
    const tap = (c: AudioContext, t: Tape, step = 1) => {
      const node = new AudioWorkletNode(c, 'pcm-tap', { numberOfOutputs: 0, processorOptions: { step } })
      node.port.onmessage = (e: MessageEvent<Float32Array>) => write(t, e.data)
      return node
    }
    ctx.createMediaStreamSource(stream).connect(tap(ctx, raw))
    diag.tapping = true
    // Engelleyici yüklenemezse tanıma ham sesle sürer.
    void startDenoiser(stream, tap).catch((err) => console.warn('[cador] gürültü engelleme yüklenemedi:', err))
  })().catch((err) => {
    starting = null
    diag.lastError = String(err)
    throw err
  })
  return starting
}

/** performance.now() cinsinden iki an arasındaki ses. */
function cut(t: Tape, from: number, to: number): Float32Array<ArrayBuffer> {
  const pos = (at: number) => t.written - Math.round(((t.at - at) * RATE) / 1000)
  const end = Math.min(t.written, Math.max(0, pos(to)))
  const start = Math.max(0, t.written - t.ring.length, Math.min(end, pos(from)))
  const out = new Float32Array(end - start)
  for (let i = 0; i < out.length; i++) out[i] = t.ring[(start + i) % t.ring.length]
  return out
}
export const slice = (from: number, to: number) => cut(raw, from, to)
/** Gürültüsü temizlenmiş aynı dilim; engelleyici çalışmıyorsa ham ses. */
export const cleanSlice = (from: number, to: number) => cut(clean.written ? clean : raw, from, to)

/** Son `ms` milisaniyenin ses yüksekliği (RMS). */
export function loudness(ms = 80): number {
  const s = slice(performance.now() - ms, performance.now())
  let sum = 0
  for (const x of s) sum += x * x
  return s.length ? Math.sqrt(sum / s.length) : 0
}

async function call<T>(path: string, body?: BodyInit): Promise<T> {
  const res = await fetch(`${BRIDGE_HTTP_URL}/cador/voice${path}`, {
    method: 'POST',
    headers: body ? { 'content-type': 'application/octet-stream' } : undefined,
    body,
    signal: AbortSignal.timeout(20000),
  })
  const data = (await res.json()) as T & { error?: string }
  if (!res.ok) throw new Error(data.error ?? `ses kilidi ${res.status}`)
  return data
}

export async function refresh(): Promise<VoiceStatus> {
  const res = await fetch(`${BRIDGE_HTTP_URL}/cador/voice`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`ses kilidi ${res.status}`)
  const s = (await res.json()) as VoiceStatus
  useStore.getState().setVoiceLock({ enrolled: s.enrolled, locked: s.locked })
  return s
}

/** Kilit devrede mi? Kapalıyken ses akışı eskisi gibi çalışır. */
export const active = () => useStore.getState().voiceLock.locked

/** Bu zaman aralığında konuşan kişi Cador'un sahibi mi? */
export async function verify(from: number, to: number): Promise<Verdict> {
  if (!active()) return { ok: true, score: 1, reason: 'kilit-kapali' }
  const t0 = performance.now()
  let v: Verdict
  try {
    await startTap()
    v = await call<Verdict>('/verify', slice(from, to))
    diag.lastError = ''
  } catch (err) {
    diag.lastError = String(err)
    v = { ok: false, score: 0, reason: 'hata' }
    useStore.getState().setError('Ses kilidi doğrulama yapamadı; komut kabul edilmedi.')
  }
  diag.ms = Math.round(performance.now() - t0)
  diag.checks++
  if (v.ok) diag.accepted++
  else diag.rejected++
  diag.last = v
  useStore.getState().setVoiceVerdict({ ok: v.ok, at: Date.now() })
  return v
}

export const enroll = {
  start: () => call<{ ok: boolean }>('/enroll/start'),
  sample: (index: number, kind: 'ad' | 'cumle', pcm: Float32Array<ArrayBuffer>) =>
    call<{ ok: boolean; seconds: number; error?: string }>(`/enroll/sample?index=${index}&kind=${kind}`, pcm),
  finish: () => call<{ ok: boolean; error?: string }>('/enroll/finish'),
  cancel: () => call('/enroll/cancel'),
}
export async function setLocked(on: boolean) {
  await call(`/lock?on=${on ? 1 : 0}`)
  await refresh()
}
