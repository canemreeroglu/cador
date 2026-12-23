import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPilot, normalizeKeys, offLimits, parseStep, parseSteps, riskyKeys, riskyLabel, saysYes, secretField } from '../bridge/pilot.mjs'

const el = (t, n, x = 10, y = 10, extra = {}) => ({ t, n, x, y, w: 8, h: 8, p: false, v: '', ...extra })
/** Gerçek fare yok: istekleri kaydeden sahte Windows. */
function fake({ els = [], title = 'Deneme', exe = 'deneme', texts = [], focused = { type: '', name: '' }, browser = false, on } = {}) {
  const calls = []
  const win = { ok: true, hwnd: 1, title, exe, els, texts, password: false, browser, box: [0, 0, 100, 100] }
  const helper = {
    calls, win, stops: 0,
    stop() { this.stops++ },
    close() {},
    async call(op, args = {}) {
      calls.push([op, args])
      const r = on?.(op, args)
      if (r) return r
      if (['find', 'front', 'look'].includes(op)) return { ...win }
      if (op === 'focused') return { ok: true, password: false, ...focused }
      return { ok: true }
    },
  }
  const pilot = createPilot({ helper, openApp: async () => 'Acildi', openUrl: async () => {}, wait: async () => {} })
  const did = () => calls.filter(([o]) => ['click', 'type', 'keys', 'scroll'].includes(o))
  return { helper, pilot, did, win }
}

test('komutlar ayrıştırılır, anlaşılmayan satır hiçbir şeyi çalıştırmaz', async () => {
  assert.deepEqual(parseStep('click "Farklı kaydet" right'), { cmd: 'click', id: null, name: 'Farklı kaydet', double: false, right: true })
  assert.equal(parseStep('click #12 double').id, 12)
  assert.equal(parseStep('type #3 "a \\"b\\""').text, 'a "b"')
  assert.equal(parseStep('press Alt + Control + Del').keys, 'ctrl+alt+delete')
  assert.equal(parseStep('scroll up 3').clicks, 3)
  assert.equal(parseStep('şimdi tıklıyorum'), null)
  assert.equal(parseSteps('type "bir\niki"\npress enter').length, 2)
  const { pilot, did } = fake({ els: [el('Button', 'Yeni')] })
  assert.match(await pilot.act('', 'click "Yeni"\nbir şey yap'), /Hiçbir şey yapılmadı/)
  assert.equal(did().length, 0)
})

test('riskli adlar Türkçe, İngilizce ve büyük harfle yakalanır; sıradanlar geçer', () => {
  for (const s of ['Sil', 'SİL', 'Gönder', 'GÖNDER', 'Delete', 'INSTALL', 'Send', 'Satın Al', 'Al', 'SAT', 'Kapat', 'Close', 'İzin ver', 'ONAYLA', 'Kaydetme', "Don't Save", 'Отправить']) assert.ok(riskyLabel(s), s)
  for (const s of ['Kaydet', 'Yeni', 'Silindir', 'Gönderilenler', 'Ekran görüntüsü al', 'Dosya', 'Alan', 'Satır']) assert.ok(!riskyLabel(s), s)
  for (const k of ['f4+alt', 'control+w', 'del', 'Shift + Del']) assert.ok(riskyKeys(k), k)
  assert.ok(!riskyKeys('ctrl+s'))
  assert.equal(normalizeKeys('S+Ctrl'), 'ctrl+s')
  assert.ok(secretField('Şifre') && secretField('PIN') && !secretField('Şirket'))
  assert.ok(offLimits({ title: 'x', exe: 'KeePassXC' }) && !offLimits({ title: 'Ziraat Bankası hissesi - Edge', exe: 'msedge' }))
})

test('onay sözü: açık evet geçer, tereddüt ve ret geçmez', () => {
  for (const s of ['Evet', 'evet gönder', 'Tamam', 'Cador, onaylıyorum', 'olur yap', 'EVET.']) assert.ok(saysYes(s), s)
  for (const s of ['hayır', 'evet ama bekle', 'gönderme', 'sakın silme', 'tamam dur', 'yok', 'yapma', '', 'hava nasıl', 'evet şimdi bana dünkü toplantıda konuştuğumuz konuları tek tek anlat']) assert.ok(!saysYes(s), s)
})

test('riskli düğme yalnızca kullanıcının kendi evetiyle tıklanır', async () => {
  const { pilot, did } = fake({ els: [el('Button', 'Gönder', 50, 60)] })
  assert.match(await pilot.act('', 'click "Gönder"'), /ONAY GEREKİYOR/)
  assert.match(await pilot.confirm(), /henüz onaylamadı/)
  assert.equal(did().length, 0)
  pilot.heard('evet gönder')
  assert.match(await pilot.confirm(), /yapıldı/)
  assert.deepEqual([did().length, did()[0][1].x, did()[0][1].y], [1, 50, 60])
  assert.match(await pilot.confirm(), /yok/) // bir onay bir kez kullanılır
  assert.equal(did().length, 1)
})

test('başka bir cümle, yeni iş ya da değişen ekran onayı düşürür', async () => {
  const a = fake({ els: [el('Button', 'Sil')] })
  await a.pilot.act('', 'click "Sil"')
  a.pilot.heard('hava nasıl')
  a.pilot.heard('evet')
  await a.pilot.confirm()
  assert.equal(a.did().length, 0)

  const b = fake({ els: [el('Button', 'Sil')] })
  await b.pilot.act('', 'click "Sil"')
  b.pilot.heard('evet')
  b.win.els = [el('Button', 'Sil', 90, 90)]
  assert.match(await b.pilot.confirm(), /aynı yerde değil/)
  assert.equal(b.did().length, 0)

  const c = fake({ els: [el('Button', 'Sil')] })
  await c.pilot.act('', 'click "Sil"')
  c.pilot.heard('evet')
  c.win.title = 'Başka belge'
  assert.match(await c.pilot.confirm(), /Pencere değişti/)
  assert.equal(c.did().length, 0)
})

test('"Tamam" düğmesi, silme soran bir pencerede onay ister', async () => {
  const a = fake({ els: [el('Button', 'Evet')], texts: ['Bu dosyayı sil ve devam et?'] })
  assert.match(await a.pilot.act('', 'click "Evet"'), /ONAY GEREKİYOR/)
  const b = fake({ els: [el('Button', 'Tamam')], texts: ['Kayıt bitti'] })
  await b.pilot.act('', 'click "Tamam"')
  assert.equal(b.did().length, 1)
})

test('Enter mesaj gönderecekse onay ister, arama kutusunda istemez', async () => {
  const chat = fake({ browser: true, focused: { type: 'Edit', name: 'Mesaj yaz' } })
  assert.match(await chat.pilot.act('', 'type "selam"\npress enter'), /ONAY GEREKİYOR/)
  assert.deepEqual(chat.did().map(([o]) => o), ['type'])
  const search = fake({ browser: true, focused: { type: 'Edit', name: 'Ara' } })
  await search.pilot.act('', 'type "chiller"\npress enter')
  assert.deepEqual(search.did().map(([o]) => o), ['type', 'keys'])
  const button = fake({ focused: { type: 'Button', name: 'Gönder' } })
  assert.match(await button.pilot.act('', 'press space'), /ONAY GEREKİYOR/)
  const mail = fake({ els: [el('Button', 'Gönder')], focused: { type: 'Document', name: 'İleti' } })
  await mail.pilot.act('', 'type "bir\niki"')
  assert.equal(mail.did()[0][1].newline, 'shift+enter')
})

test('parola alanına yazılmaz, parola kasasına dokunulmaz', async () => {
  const a = fake({ els: [el('Edit', 'Hesap', 10, 10, { p: true })] })
  await a.pilot.look('')
  assert.match(await a.pilot.act('', 'type #1 "gizli"'), /yazmam/)
  const b = fake({ focused: { type: 'Edit', name: '', password: true } })
  assert.match(await b.pilot.act('', 'type "gizli"'), /yazmam/)
  const c = fake({ exe: 'keepass', els: [el('Button', 'Kopyala')] })
  assert.match(await c.pilot.act('', 'click "Kopyala"'), /dokunmam/)
  assert.equal(a.did().length + b.did().length + c.did().length, 0)
})

test('kaymış numara tıklanmaz; araya girince kalan adımlar durur', async () => {
  const a = fake({ els: [el('Button', 'Yeni', 10, 10)] })
  await a.pilot.look('')
  a.win.els = [el('Button', 'Eski', 10, 10)]
  assert.match(await a.pilot.act('', 'click #1'), /ekran değişti/)
  assert.equal(a.did().length, 0)
  const b = fake({ els: [el('Button', 'Bir'), el('Button', 'İki')], on: (op) => void (op === 'click' && b.pilot.stop()) })
  assert.match(await b.pilot.act('', 'click "Bir"\nclick "İki"'), /DURDURULDU/)
  assert.equal(b.did().length, 1)
})

test('kart numarası modele gitmez', async () => {
  const { pilot } = fake({ texts: ['Kart 4111 1111 1111 1111'] })
  assert.doesNotMatch((await pilot.look('')).text, /4111/)
})
