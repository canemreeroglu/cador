import test from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'cador-phone-'))
process.env.USERPROFILE = process.env.HOME = home
process.env.JARVIS_FILE_ROOTS = home
process.env.CADOR_PHONE_PORT = '8795'
process.env.CADOR_PHONE_HOST = '127.0.0.1'
mkdirSync(join(home, '.ssh'))
writeFileSync(join(home, '.ssh', 'id_rsa'), 'gizli')
const phone = await import('../bridge/phone.mjs')

const HOST = '127.0.0.1:8795'
let cookie = ''
const call = (method, path, body, headers = {}) =>
  new Promise((ok, no) => {
    const req = https.request({ host: '127.0.0.1', port: 8795, method, path, rejectUnauthorized: false, agent: false, headers: { host: HOST, origin: `https://${HOST}`, cookie, ...headers } }, (res) => {
      const c = []
      res.on('data', (x) => c.push(x)).on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c).toString() }))
    })
    req.on('error', no)
    req.end(body)
  })

test('telefon kapısı', { skip: process.platform !== 'win32' }, async (t) => {
  await t.test('eşleşme yokken hiç dinlemez', async () => {
    await phone.startPhone(1)
    assert.equal(phone.phoneInfo().listening, false)
  })
  const { url } = await phone.pairPhone()
  const code = url.split('#')[1]
  await t.test('eşleşmemiş telefon hiçbir şeye ulaşamaz', async () => {
    for (const [m, p] of [['GET', '/me'], ['GET', '/files'], ['GET', '/download?path=x'], ['POST', '/ask'], ['POST', '/upload?name=a.txt']])
      assert.equal((await call(m, p, m === 'POST' ? '{}' : undefined)).status, 401, p)
  })
  await t.test('yanlış kod ve yabancı kaynak reddedilir', async () => {
    assert.equal((await call('POST', '/pair', JSON.stringify({ code: 'yanlis' }))).status, 403)
    assert.equal((await call('POST', '/pair', JSON.stringify({ code }), { origin: 'https://kotu.example' })).status, 403)
  })
  await t.test('doğru kod bir kez geçer', async () => {
    const r = await call('POST', '/pair', JSON.stringify({ code }))
    assert.equal(r.status, 200)
    const set = r.headers['set-cookie'][0]
    assert.match(set, /Secure; HttpOnly; SameSite=Strict/)
    assert.equal((await call('POST', '/pair', JSON.stringify({ code }))).status, 403)
    cookie = set.split(';')[0]
    assert.equal((await call('GET', '/me')).status, 200)
    assert.ok(!readFileSync(join(home, '.cador', 'telefon', 'cihaz.json'), 'utf8').includes(cookie.split('=')[1]))
  })
  await t.test('dosya gelir, üstüne yazmaz, klasör dışına çıkamaz', async () => {
    const inbox = join(home, 'Documents', 'Cador Paylasim', 'Telefondan')
    assert.equal(JSON.parse((await call('POST', '/upload?name=foto.jpg', 'bir')).body).name, 'foto.jpg')
    assert.equal(JSON.parse((await call('POST', '/upload?name=foto.jpg', 'iki')).body).name, 'foto (1).jpg')
    assert.equal(readFileSync(join(inbox, 'foto.jpg'), 'utf8'), 'bir')
    await call('POST', `/upload?name=${encodeURIComponent('..\\..\\kacak.bat')}`, 'x')
    assert.ok(existsSync(join(inbox, 'kacak.bat')) && !existsSync(join(home, 'kacak.bat')))
    const d = await call('GET', `/download?path=${encodeURIComponent(join(inbox, 'foto.jpg'))}`)
    assert.equal(d.body, 'bir')
  })
  await t.test('anahtar ve kök dışı dosyalar kapalı', async () => {
    for (const p of [join(home, '.ssh', 'id_rsa'), join(home, '.cador', 'telefon', 'anahtar.pem'), 'C:\\Windows\\win.ini'])
      assert.equal((await call('GET', `/download?path=${encodeURIComponent(p)}`)).status, 403, p)
    assert.ok(!(await call('GET', `/files?path=${encodeURIComponent(home)}`)).body.includes('.ssh'))
  })
  await t.test('bağlantı kaldırılınca kapı kapanır', async () => {
    phone.unpairPhone()
    await assert.rejects(call('GET', '/me'))
  })
})
