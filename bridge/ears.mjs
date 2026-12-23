import { LOCAL_DIR } from './paths.mjs'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadFrom } from './models.mjs'
import { voiced } from './voiceid.mjs'

/**
 * CADOR — kulak: bu bilgisayarda çalışan konuşma tanıma.
 *
 * Birinci yol whisper.cpp sunucusudur (ekran kartında, large-v3-turbo). Ona
 * "Cador", "hakediş", "chiller" gibi kelimeler ipucu olarak verilir; ölçümde
 * kelime hatasını %26'dan %6'ya indirdi. Kurulu değilse ya da düşerse ikinci
 * yol, ONNX ile çalışan aynı modeldir. Ses bilgisayardan çıkmaz.
 */

const DIR = LOCAL_DIR
const CPP = join(DIR, 'whispercpp')
const EXE = join(CPP, 'Release', 'whisper-server.exe')
const MODEL = join(CPP, 'modeller', process.env.CADOR_WHISPER ?? 'ggml-large-v3-turbo.bin')
const PORT = Number(process.env.CADOR_WHISPER_PORT ?? 11436)
const URL_ = `http://127.0.0.1:${PORT}`
const WHISPER_ID = 'onnx-community/whisper-large-v3-turbo'
const WHISPER_ROOT = join(DIR, 'whisper')

const fast = existsSync(EXE) && existsSync(MODEL)
const slow = existsSync(join(WHISPER_ROOT, WHISPER_ID, 'onnx', 'encoder_model_fp16.onnx'))
export const earsInstalled = { any: fast || slow, fast }

const HINT = process.env.CADOR_WORDS ?? 'Hey Cador. Cador, hakediş, keşif, metraj, chiller, CRAH, UPS, jeneratör, BIST, Outlook, Excel.'

let child = null
let starting = null
let failures = 0

function startServer() {
  starting ??= (async () => {
    child = spawn(EXE, ['-m', MODEL, '--host', '127.0.0.1', '--port', String(PORT), '-l', 'tr', '-t', '6', '-nt', '-sns'], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, CUDA_CACHE_MAXSIZE: '2147483648', CUDA_CACHE_PATH: join(DIR, 'cuda-onbellek') },
    })
    const mine = child
    mine.once('error', () => {})
    mine.once('exit', () => {
      if (child === mine) {
        child = null
        starting = null
      }
    })
    for (let i = 0; i < 150; i++) {
      if (child !== mine) throw new Error('konuşma sunucusu kapandı')
      try {
        await fetch(URL_, { signal: AbortSignal.timeout(1000) })
        // İlk çalıştırma yavaştır; ilk komut beklemesin.
        await infer(new Float32Array(16000))
        return
      } catch {
        await new Promise((r) => setTimeout(r, 200))
      }
    }
    throw new Error('konuşma sunucusu başlamadı')
  })().catch((err) => {
    starting = null
    child?.kill()
    child = null
    throw err
  })
  return starting
}

export function wav(pcm) {
  const b = Buffer.alloc(44 + pcm.length * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + pcm.length * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24)
  b.writeUInt32LE(32000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(pcm.length * 2, 40)
  for (let i = 0; i < pcm.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2)
  return b
}

async function infer(pcm) {
  const form = new FormData()
  form.append('file', new Blob([wav(pcm)]), 'ses.wav')
  form.append('response_format', 'json')
  form.append('temperature', '0')
  form.append('prompt', HINT)
  const res = await fetch(`${URL_}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`konuşma sunucusu ${res.status}`)
  return String((await res.json()).text ?? '')
}

/**
 * Kodlayıcı ekran kartında, çözücü işlemcide.
 *
 * Bu modelin çözücüsü DirectML'de bozuk metin üretiyor, tümleşik Intel ekran
 * kartı ise işlemciden yavaş. Ölçülen: NVIDIA + işlemci 1,2-3 sn, yalnız işlemci
 * 6-7 sn. transformers.js iki parçaya ayrı aygıt seçtirmediği için oturum
 * açılışında ayarlanır. CADOR_GPU: DirectML aygıt sırası, 'yok' = işlemci.
 */
const GPU = process.env.CADOR_GPU ?? '1'
let patched = false
async function splitDevices() {
  if (patched || GPU === 'yok') return
  patched = true
  const ort = await import('onnxruntime-node')
  const Session = ort.InferenceSession ?? ort.default.InferenceSession
  const create = Session.create.bind(Session)
  Session.create = async (model, options) => {
    if (typeof model !== 'string' || !/whisper.*[\\/]encoder_model/.test(model)) return create(model, options)
    try {
      return await create(model, { ...options, executionProviders: [{ name: 'dml', deviceId: Number(GPU) }], logSeverityLevel: 3 })
    } catch (err) {
      console.warn(`[cador] ekran kartı kullanılamadı, işlemciyle sürüyor: ${err.message}`)
      return create(model, options)
    }
  }
}

let earsLoading = null
function onnxEars() {
  earsLoading ??= loadFrom(WHISPER_ROOT, async (tf) => {
    await splitDevices()
    const asr = await tf.pipeline('automatic-speech-recognition', WHISPER_ID, {
      device: 'cpu',
      dtype: { encoder_model: 'fp16', decoder_model_merged: 'fp16' },
    })
    // İlk çalıştırma yavaştır; ilk komut beklemesin.
    await asr(new Float32Array(16000), { language: 'turkish', task: 'transcribe', max_new_tokens: 2 })
    return asr
  }).catch((err) => {
    earsLoading = null
    throw err
  })
  return earsLoading
}

/** Whisper'ın sessizlikte ya da uğultuda uydurduğu bilinen kalıplar. */
const PHANTOM = /^\W*(altyazı.*|izlediğiniz için teşekkür.*|abone ol.*|devam edecek\W*|\[[^\]]*\]|\([^)]*\)|\*[^*]*\*)\W*$/i

/** Uydurma metni ve takılı plak gibi yinelenen cümleleri ayıklar. */
export function cleanTranscript(raw) {
  let t = String(raw).replace(/\s+/g, ' ').trim()
  if (PHANTOM.test(t)) return ''
  // İpucu listesi sessizlikte aynen geri gelebilir.
  if (t.length > 30 && HINT.startsWith(t.slice(0, 30))) return ''
  t = t.replace(/(.{6,}?[.!?])(?:\s*\1)+/g, '$1')
  return t
}

let hearing = Promise.resolve()
export function transcribe(pcm) {
  const job = hearing.then(async () => {
    if (voiced(pcm).length < 16000 * 0.25) return ''
    let text = null
    if (fast && failures < 3) {
      try {
        await startServer()
        text = await infer(pcm)
        failures = 0
      } catch (err) {
        failures++
        console.warn(`[cador] hızlı kulak: ${err.message}`)
      }
    }
    if (text === null) {
      if (!slow) throw new Error('konuşma tanıma kurulu değil')
      text = (await (await onnxEars())(pcm, { language: 'turkish', task: 'transcribe', max_new_tokens: 160 })).text
    }
    return cleanTranscript(text)
  })
  hearing = job.catch(() => {})
  return job
}

/** İlk komut beklemesin diye önceden yükler. */
export const warmEars = () => (fast ? startServer().catch((e) => (slow ? onnxEars() : Promise.reject(e))) : slow ? onnxEars() : Promise.resolve())

export const stopEars = () => child?.kill()
process.once('exit', stopEars)
