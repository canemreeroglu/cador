import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CADOR_HOME } from './cador.mjs'
import { loadFrom } from './models.mjs'

/**
 * CADOR — ses kilidi (konuşmacı doğrulama).
 *
 * Konuşma tanıma "ne söylendi" sorusunu yanıtlar; burası "kim söyledi" sorusunu.
 * WeSpeaker ResNet34 modeli bir ses parçasını 256 sayılık bir ses izine çevirir;
 * aynı kişinin izleri birbirine yakın, farklı kişilerinki uzaktır.
 *
 * Her şey bu bilgisayarda çalışır. Diske yalnızca ses izi yazılır
 * (~/.cador/voice-profile.json); ses kaydı hiçbir yerde saklanmaz.
 *
 * Kilit açıkken bir hata olursa yanıt "hayır"dır: doğrulanamayan ses kabul
 * edilmez. Bu bir kolaylık filtresidir, parola değildir — kaydedilmiş bir ses
 * onu aldatabilir.
 */

const MODEL_ID = 'onnx-community/wespeaker-voxceleb-resnet34-LM'
const MODEL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'models')
const PROFILE_PATH = join(CADOR_HOME, 'voice-profile.json')

export const RATE = 16000
const FRAME = 320 // 20 ms
/** Bundan kısa konuşmada iz güvenilir değildir. */
const MIN_VOICED = 0.3
/** Bundan kısa konuşma "kısa" sayılır; izi doğal olarak daha dağınıktır. */
const SHORT_VOICED = 1.4
const SHORT_SLACK = 0.03
/** Eşik bu aralıkta kalır; kayıttaki tutarlılığa göre belirlenir. */
const MIN_THRESHOLD = 0.46
const MAX_THRESHOLD = 0.52
/** Kayıttaki bir örnek diğerlerine bundan az benziyorsa başka biri karışmıştır. */
const MIN_CONSISTENCY = 0.35
const MIN_SAMPLES = 6
/** 30 saniyelik float32 ses. */
const MAX_BYTES = RATE * 4 * 30

// --------------------------------------------------------------------------
// Matematik
// --------------------------------------------------------------------------

export function unit(v) {
  let n = 0
  for (const x of v) n += x * x
  n = Math.sqrt(n) || 1
  return Array.from(v, (x) => x / n)
}
export const cosine = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
const centroid = (list) => unit(list[0].map((_, i) => list.reduce((s, v) => s + v[i], 0)))

/** Sessizliği atar: ses izine yalnızca konuşma girsin. */
export function voiced(pcm) {
  const n = Math.floor(pcm.length / FRAME)
  if (!n) return new Float32Array(0)
  const e = new Float32Array(n)
  for (let f = 0; f < n; f++) {
    let s = 0
    for (let i = f * FRAME; i < (f + 1) * FRAME; i++) s += pcm[i] * pcm[i]
    e[f] = Math.sqrt(s / FRAME)
  }
  const sorted = Float32Array.from(e).sort()
  const peak = sorted[Math.floor(n * 0.95)]
  if (peak < 0.003) return new Float32Array(0)
  const gate = Math.max(0.002, peak * 0.12)
  const keep = new Uint8Array(n)
  for (let f = 0; f < n; f++) {
    if (e[f] <= gate) continue
    for (let k = Math.max(0, f - 3); k <= Math.min(n - 1, f + 3); k++) keep[k] = 1
  }
  const count = keep.reduce((s, x) => s + x, 0)
  const out = new Float32Array(count * FRAME)
  let at = 0
  for (let f = 0; f < n; f++) {
    if (!keep[f]) continue
    out.set(pcm.subarray(f * FRAME, (f + 1) * FRAME), at)
    at += FRAME
  }
  return out
}

/** Ses izini profille karşılaştırır: genel ortalama ya da en yakın iki örnek. */
export function scoreAgainst(profile, emb) {
  const near = profile.samples.map((s) => cosine(s, emb)).sort((a, b) => b - a)
  return Math.max(cosine(profile.centroid, emb), (near[0] + near[1]) / 2)
}

/** Örneklerden profil çıkarır. Tutarsızsa hangi örneklerin uymadığını söyler. */
export function buildProfile(samples) {
  if (samples.length < MIN_SAMPLES) return { error: 'Yeterli ses örneği yok.' }
  const loo = samples.map((s, i) => cosine(s, centroid(samples.filter((_, j) => j !== i))))
  const odd = loo.flatMap((x, i) => (x < MIN_CONSISTENCY ? [i] : []))
  if (odd.length) return { error: 'Örnekler birbirine benzemiyor; araya başka ses karışmış olabilir.', odd }
  const threshold = Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, Math.min(...loo) - 0.2))
  return { profile: { version: 1, model: MODEL_ID, centroid: centroid(samples), samples, threshold, locked: true, createdAt: new Date().toISOString() } }
}

// --------------------------------------------------------------------------
// Model
// --------------------------------------------------------------------------

let loading = null
function model() {
  loading ??= loadFrom(MODEL_ROOT, async ({ AutoProcessor, WeSpeakerResNetModel }) => {
    const [proc, net] = await Promise.all([
      AutoProcessor.from_pretrained(MODEL_ID),
      WeSpeakerResNetModel.from_pretrained(MODEL_ID, { dtype: 'fp32' }),
    ])
    return { proc, net }
  }).catch((err) => {
    loading = null
    throw err
  })
  return loading
}

/** Konuşma kısmının ses izi; yeterli konuşma yoksa null. */
export async function embed(pcm) {
  const speech = voiced(pcm)
  const seconds = speech.length / RATE
  if (seconds < MIN_VOICED) return { seconds, emb: null }
  const { proc, net } = await model()
  const out = await net(await proc(speech))
  const t = out.last_hidden_state ?? out.embeddings ?? Object.values(out)[0]
  return { seconds, emb: unit(t.data) }
}

// --------------------------------------------------------------------------
// Profil
// --------------------------------------------------------------------------

let profile = null
/** Dosya var ama okunamıyorsa kilit açık sayılır ve hiçbir ses geçmez. */
let broken = false
if (existsSync(PROFILE_PATH)) {
  try {
    const p = JSON.parse(readFileSync(PROFILE_PATH, 'utf8'))
    if (!Array.isArray(p.centroid) || !(p.samples?.length >= 2) || !(p.threshold > 0)) throw new Error('eksik alan')
    profile = p
  } catch (err) {
    broken = true
    console.warn(`[cador] ses profili okunamadı: ${err.message}`)
  }
}

function saveProfile(p) {
  const tmp = `${PROFILE_PATH}.tmp`
  writeFileSync(tmp, JSON.stringify(p), 'utf8')
  renameSync(tmp, PROFILE_PATH)
  profile = p
  broken = false
}

const status = () => ({
  enrolled: Boolean(profile) || broken,
  locked: broken || Boolean(profile?.locked),
  threshold: profile?.threshold ?? null,
  createdAt: profile?.createdAt ?? null,
  broken,
})

/**
 * Kararların kısa kaydı: yalnızca puan ve süre, ses ya da söz yok. "Beni
 * tanımıyor" dendiğinde eşiği tahminle değil ölçümle ayarlamak için.
 */
const LOG_PATH = join(CADOR_HOME, 'ses-kilidi.jsonl')
function record(v) {
  try {
    if (existsSync(LOG_PATH) && statSync(LOG_PATH).size > 500_000) renameSync(LOG_PATH, `${LOG_PATH}.eski`)
    appendFileSync(LOG_PATH, `${JSON.stringify({ at: new Date().toISOString(), ok: v.ok, score: Number(v.score.toFixed(3)), need: Number(v.need.toFixed(3)), sn: Number(v.seconds.toFixed(2)) })}\n`)
  } catch {
    /* kayıt tutulamadıysa doğrulama yine çalışır */
  }
  return v
}

/** Kilit devrede mi? Profil bozuksa da evet: herkese açık kalmaktansa. */
export const voiceLocked = () => broken || Boolean(profile?.locked)

export async function verify(pcm) {
  if (broken) return { ok: false, score: 0, reason: 'profil-bozuk' }
  if (!profile?.locked) return { ok: true, score: 1, reason: 'kilit-kapali' }
  const { seconds, emb } = await embed(pcm)
  if (!emb) return { ok: false, score: 0, seconds, reason: 'cok-kisa' }
  const score = scoreAgainst(profile, emb)
  const need = profile.threshold - (seconds < SHORT_VOICED ? SHORT_SLACK : 0)
  return record({ ok: score >= need, score, need, seconds, reason: score >= need ? 'taninan-ses' : 'yabanci-ses' })
}

if (profile?.locked) void model().catch((err) => console.warn(`[cador] ses modeli yüklenemedi: ${err.message}`))

// --------------------------------------------------------------------------
// HTTP
// --------------------------------------------------------------------------

/** Süren kayıt. Bellekte durur; bitirilmezse hiçbir iz kalmaz. */
let pending = null

export async function readPcm(req) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > MAX_BYTES) throw Object.assign(new Error('ses çok uzun'), { status: 413 })
    chunks.push(c)
  }
  const buf = Buffer.concat(chunks)
  if (buf.length % 4) throw Object.assign(new Error('geçersiz ses'), { status: 400 })
  const pcm = new Float32Array(buf.length / 4)
  for (let i = 0; i < pcm.length; i++) {
    const v = buf.readFloatLE(i * 4)
    pcm[i] = Number.isFinite(v) ? v : 0
  }
  return pcm
}

export async function handleVoice(req, res, cors) {
  const send = (code, body) => {
    res.writeHead(code, { ...cors, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const path = req.url.split('?')[0]
  const query = new URL(req.url, 'http://x').searchParams
  try {
    if (req.method === 'GET' && path === '/cador/voice') return send(200, status())
    if (req.method !== 'POST') return send(405, { error: 'yöntem desteklenmiyor' })
    switch (path) {
      case '/cador/voice/verify':
        return send(200, await verify(await readPcm(req)))
      case '/cador/voice/enroll/start':
        await model()
        pending = []
        return send(200, { ok: true })
      case '/cador/voice/enroll/sample': {
        if (!pending) return send(409, { error: 'Kayıt başlatılmamış.' })
        const index = Number(query.get('index'))
        if (!Number.isInteger(index) || index < 0 || index > 20) return send(400, { error: 'geçersiz sıra' })
        const need = query.get('kind') === 'ad' ? 0.35 : 1.4
        const { seconds, emb } = await embed(await readPcm(req))
        if (!emb || seconds < need) return send(200, { ok: false, seconds, error: 'Sizi yeterince duyamadım. Biraz daha yüksek sesle tekrar okuyun.' })
        pending[index] = emb
        return send(200, { ok: true, seconds })
      }
      case '/cador/voice/enroll/finish': {
        if (!pending) return send(409, { error: 'Kayıt başlatılmamış.' })
        const built = buildProfile(pending.filter(Boolean))
        if (built.error) return send(200, { ok: false, ...built })
        saveProfile(built.profile)
        pending = null
        return send(200, { ok: true, ...status() })
      }
      case '/cador/voice/enroll/cancel':
        pending = null
        return send(200, { ok: true })
      case '/cador/voice/lock':
        if (!profile) return send(409, { error: 'Önce sesinizi kaydedin.' })
        saveProfile({ ...profile, locked: query.get('on') === '1' })
        return send(200, status())
      case '/cador/voice/forget':
        rmSync(PROFILE_PATH, { force: true })
        profile = null
        broken = false
        return send(200, status())
      default:
        return send(404, { error: 'bulunamadı' })
    }
  } catch (err) {
    console.warn(`[cador] ses kilidi hatası: ${err.message}`)
    return send(err.status ?? 500, { error: err.message })
  }
}
