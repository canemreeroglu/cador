import { execFile } from 'node:child_process'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import https from 'node:https'
import { homedir, networkInterfaces } from 'node:os'
import { basename, dirname, extname, join, parse, resolve as resolvePath } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { CADOR_HOME, FROM_PHONE, ROOTS, TO_PHONE, fileProblem } from './cador.mjs'

/**
 * CADOR — telefon kapısı.
 *
 * Köprünün kendisi yalnızca bu bilgisayara açıktır ve öyle kalır. Telefon için
 * ayrı, küçük bir HTTPS sunucusu vardır: yazışma, dosya alma ve gönderme.
 *
 *  - Eşleştirilmiş telefon yoksa ve eşleştirme ekranı açık değilse hiç dinlemez.
 *  - Eşleştirme, bilgisayarın ekranındaki QR ile yapılır: 5 dakika geçerli, tek
 *    kullanımlık. Yeni telefon eşleşince eskisinin erişimi biter.
 *  - Telefona verilen anahtarın yalnızca özeti diske yazılır.
 *  - Parola, anahtar ve tarayıcı profili klasörleri policy.mjs ile kapalıdır.
 */

const PORT = Number(process.env.CADOR_PHONE_PORT ?? 8790)
const DIR = join(CADOR_HOME, 'telefon')
const DEVICE = join(DIR, 'cihaz.json')
const PAGE = join(dirname(fileURLToPath(import.meta.url)), 'phone.html')
const PAIR_MS = 5 * 60_000
const MAX_UPLOAD = 4 * 1024 ** 3
const COOKIE = '__Host-cador'

const sha = (s) => createHash('sha256').update(s).digest()
let device = null
try {
  device = JSON.parse(readFileSync(DEVICE, 'utf8'))
} catch {
  /* eşleşmiş telefon yok */
}
let pairing = null
let server = null
let bridgePort = 8787
let lastSeen = 0

function lanAddress() {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    list.filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => ({ name, ip: a.address })))
  // Sanal bağdaştırıcılar (Hyper-V, WSL, VPN) telefonun ulaşamayacağı adreslerdir.
  return (all.find((a) => /wi-?fi|kablosuz|wlan/i.test(a.name)) ?? all.find((a) => !/vethernet|virtual|vmware|wsl/i.test(a.name)) ?? all[0])?.ip ?? null
}

/** Kendinden imzalı sertifika. Git ile gelen openssl kullanılır. */
async function certificate() {
  const key = join(DIR, 'anahtar.pem')
  const cert = join(DIR, 'sertifika.pem')
  if (!existsSync(key) || !existsSync(cert)) {
    mkdirSync(DIR, { recursive: true })
    const exe = [
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'usr', 'bin', 'openssl.exe'),
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'mingw64', 'bin', 'openssl.exe'),
      join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git', 'usr', 'bin', 'openssl.exe'),
    ].find(existsSync)
    if (!exe) throw new Error('Şifreli bağlantı için Git (openssl) gerekli.')
    // iOS, 825 günden uzun süreli sertifikaları kabul etmez.
    await new Promise((ok, no) =>
      execFile(exe, ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '800',
        '-keyout', key, '-out', cert, '-subj', '/CN=Cador', '-addext', `subjectAltName=DNS:cador.local,IP:${lanAddress() ?? '127.0.0.1'}`,
        '-addext', 'extendedKeyUsage=serverAuth'],
      { windowsHide: true, env: { ...process.env, MSYS_NO_PATHCONV: '1', MSYS2_ARG_CONV_EXCL: '*' } }, (e, _o, err) => (e ? no(new Error(String(err).slice(-200))) : ok())))
  }
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

export const phoneInfo = () => ({
  paired: Boolean(device),
  pairedAt: device?.at ?? null,
  listening: Boolean(server?.listening),
  lastSeen: lastSeen || null,
  pairing: Boolean(pairing && pairing.until > Date.now()),
})

async function listen() {
  if (server) return
  const s = https.createServer(await certificate(), (req, res) => {
    handle(req, res).catch((err) => {
      console.warn(`[cador] telefon isteği: ${err.message}`)
      if (!res.headersSent) json(res, err.status ?? 500, { error: 'İşlem yapılamadı.' })
      else res.destroy()
    })
  })
  await new Promise((ok, no) => {
    s.once('error', no)
    s.listen(PORT, process.env.CADOR_PHONE_HOST ?? '0.0.0.0', ok)
  })
  server = s
  console.log(`[cador] telefon kapısı açık: https://${lanAddress()}:${PORT}`)
}

export async function startPhone(port) {
  bridgePort = port
  if (device) await listen()
}

export async function pairPhone() {
  await listen()
  const ip = lanAddress()
  if (!ip) throw new Error('Bilgisayar bir ağa bağlı değil.')
  const code = randomBytes(18).toString('base64url')
  pairing = { hash: sha(code), until: Date.now() + PAIR_MS, tries: 0 }
  setTimeout(() => {
    if (!device && pairing && pairing.until <= Date.now()) close()
  }, PAIR_MS + 1000).unref()
  // Kod adresin # kısmında: sunucu günlüklerine ve tarayıcı isteğine girmez.
  return { url: `https://${ip}:${PORT}/#${code}`, address: `https://${ip}:${PORT}`, seconds: PAIR_MS / 1000 }
}

function close() {
  pairing = null
  dropLink()
  server?.close()
  server?.closeAllConnections()
  server = null
}

export function unpairPhone() {
  device = null
  rmSync(DEVICE, { force: true })
  close()
  return phoneInfo()
}

// --------------------------------------------------------------------------
// Cador ile yazışma: köprüye, bilgisayardaki arayüz gibi bağlanır.
// --------------------------------------------------------------------------

let link = null
let idle = null
let seq = 0

function dropLink() {
  clearTimeout(idle)
  link?.close()
  link = null
}

async function bridge() {
  clearTimeout(idle)
  idle = setTimeout(dropLink, 10 * 60_000)
  idle.unref()
  if (link?.readyState === WebSocket.OPEN) return link
  const ws = new WebSocket(`ws://127.0.0.1:${bridgePort}`, { origin: 'http://localhost:5173' })
  await new Promise((ok, no) => {
    ws.once('open', ok)
    ws.once('error', no)
  })
  ws.setMaxListeners(20)
  ws.on('error', () => {})
  ws.on('message', (raw) => {
    const m = JSON.parse(raw)
    if (m.type === 'capture') ws.send(JSON.stringify({ type: 'reply', id: m.id, error: 'Telefondan sorulduğu için bilgisayarın kamerası kullanılmıyor.' }))
  })
  link = ws
  return ws
}

async function ask(text, res) {
  const ws = await bridge()
  const id = `tel${++seq}`
  res.writeHead(200, { ...SAFE, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' })
  const out = (o) => res.write(JSON.stringify(o) + '\n')
  await new Promise((done) => {
    let timer
    const end = () => {
      clearTimeout(timer)
      ws.off('message', on)
      ws.off('close', lost)
      done()
    }
    const lost = () => {
      out({ error: 'Bağlantı koptu, tekrar deneyin.' })
      end()
    }
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(lost, 120_000)
    }
    const on = (raw) => {
      const m = JSON.parse(raw)
      if (m.ask !== id) return
      arm()
      if (m.type === 'text') out({ text: m.delta })
      else if (m.type === 'tool') out({ tool: String(m.name).split('__').pop().replaceAll('_', ' ') })
      else if (m.type === 'done') {
        out({ done: true, full: m.text ?? '' })
        end()
      } else if (m.type === 'error') {
        out({ error: m.message })
        end()
      }
    }
    ws.on('message', on)
    ws.on('close', lost)
    res.on('close', () => {
      if (!res.writableEnded) {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'interrupt' }))
        end()
      }
    })
    arm()
    ws.send(JSON.stringify({ type: 'ask', id, text: `[iPhone'dan yazılı mesaj] ${text}` }))
  })
  res.end()
}

// --------------------------------------------------------------------------
// HTTP
// --------------------------------------------------------------------------

const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' }
function json(res, code, body, extra = {}) {
  res.writeHead(code, { ...SAFE, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra })
  res.end(JSON.stringify(body))
}
const fail = (status, message) => Object.assign(new Error(message), { status })

function known(req) {
  if (!device) return false
  const raw = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))
  if (!raw) return false
  return timingSafeEqual(sha(raw.slice(COOKIE.length + 1)), Buffer.from(device.hash, 'hex'))
}

async function readJsonBody(req) {
  let s = ''
  for await (const c of req) {
    s += c
    if (s.length > 64 * 1024) throw fail(413, 'çok uzun')
  }
  try {
    return JSON.parse(s)
  } catch {
    throw fail(400, 'geçersiz istek')
  }
}

/** Dosya adından klasör ve Windows'un kabul etmediği karakterleri ayıklar. */
export function safeName(raw) {
  const n = basename(String(raw).replaceAll('\\', '/')).replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '').slice(0, 150)
  return !n || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `dosya-${n || 'adsiz'}` : n
}

async function freePath(dir, name) {
  const { name: base, ext } = parse(name)
  for (let i = 0; ; i++) {
    const p = join(dir, i ? `${base} (${i})${ext}` : name)
    if (!existsSync(p)) return p
  }
}

const TYPES = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8' }

async function handle(req, res) {
  const url = new URL(req.url, 'https://x')
  const route = `${req.method} ${url.pathname}`
  if (route === 'GET /') {
    res.writeHead(200, {
      ...SAFE,
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
    })
    return res.end(readFileSync(PAGE))
  }
  // Başka bir sayfanın telefondaki oturumu kullanmasını engeller.
  if (req.method === 'POST' && req.headers.origin !== `https://${req.headers.host}`) throw fail(403, 'yabancı kaynak')

  if (route === 'POST /pair') {
    const { code } = await readJsonBody(req)
    const p = pairing
    const ok = p && p.until > Date.now() && ++p.tries <= 5 && timingSafeEqual(sha(String(code ?? '')), p.hash)
    if (!ok) return json(res, 403, { error: 'Kod geçersiz ya da süresi dolmuş. Bilgisayarda yeni kod açın.' })
    pairing = null
    const token = randomBytes(32).toString('base64url')
    device = { hash: sha(token).toString('hex'), at: new Date().toISOString() }
    writeFileSync(DEVICE, JSON.stringify(device), 'utf8')
    dropLink()
    console.log('[cador] telefon eşleştirildi')
    return json(res, 200, { ok: true }, { 'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Strict` })
  }

  if (!known(req)) return json(res, 401, { error: 'Bu telefon eşleştirilmemiş.' })
  lastSeen = Date.now()

  if (route === 'GET /me') return json(res, 200, { ok: true })
  if (route === 'POST /ask') {
    const { text } = await readJsonBody(req)
    if (typeof text !== 'string' || !text.trim()) throw fail(400, 'boş')
    return ask(text.trim().slice(0, 8000), res)
  }
  if (route === 'POST /upload') {
    const to = await freePath(FROM_PHONE, safeName(url.searchParams.get('name') ?? ''))
    let size = 0
    const cap = new Transform({
      transform(c, _e, cb) {
        size += c.length
        cb(size > MAX_UPLOAD ? fail(413, 'dosya çok büyük') : null, c)
      },
    })
    try {
      await pipeline(req, cap, createWriteStream(to, { flags: 'wx' }))
    } catch (err) {
      await rm(to, { force: true })
      throw err
    }
    return json(res, 200, { ok: true, name: basename(to), size })
  }
  if (route === 'GET /files') {
    const asked = url.searchParams.get('path')
    if (!asked) {
      return json(res, 200, {
        path: '',
        items: [
          { name: 'Telefona gelenler', path: TO_PHONE, dir: true },
          { name: 'Telefondan gönderilenler', path: FROM_PHONE, dir: true },
          ...['Desktop:Masaüstü', 'Documents:Belgeler', 'Downloads:İndirilenler', 'Pictures:Resimler'].map((x) => x.split(':')).map(([d, name]) => ({ name, path: join(homedir(), d), dir: true })).filter((x) => existsSync(x.path)),
          ...ROOTS.filter((r) => /^[A-Z]:\\$/i.test(r)).map((r) => ({ name: `${r[0]}: sürücüsü`, path: r, dir: true })),
        ],
      })
    }
    const dir = resolvePath(asked)
    if (fileProblem(dir)) throw fail(403, 'kapalı klasör')
    const items = []
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.name.startsWith('$') || fileProblem(p)) continue
      if (e.isDirectory()) items.push({ name: e.name, path: p, dir: true })
      else if (e.isFile() && items.length < 2000) {
        const s = await stat(p).catch(() => null)
        if (s) items.push({ name: e.name, path: p, size: s.size, at: s.mtimeMs })
      }
    }
    items.sort((a, b) => Number(Boolean(b.dir)) - Number(Boolean(a.dir)) || (a.dir ? a.name.localeCompare(b.name, 'tr') : b.at - a.at))
    return json(res, 200, { path: dir, up: dirname(dir) !== dir ? dirname(dir) : '', items })
  }
  if (route === 'GET /download') {
    const p = resolvePath(url.searchParams.get('path') ?? '')
    if (fileProblem(p)) throw fail(403, 'kapalı dosya')
    const s = await stat(p).catch(() => null)
    if (!s?.isFile()) throw fail(404, 'yok')
    res.writeHead(200, {
      ...SAFE,
      'content-type': TYPES[extname(p).toLowerCase()] ?? 'application/octet-stream',
      'content-length': s.size,
      'content-security-policy': "default-src 'none'; sandbox",
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(basename(p)).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`,
    })
    return pipeline(createReadStream(p), res)
  }
  throw fail(404, 'bulunamadı')
}
