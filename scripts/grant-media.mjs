// Cador penceresinin tarayıcı profiline, yalnızca Cador'un kendi adresi
// (http://localhost:5173) için mikrofon ve kamera izni yazar; böylece izin her
// açılışta sorulmaz. Başka hiçbir siteye izin verilmez.
// Kullanım: node scripts/grant-media.mjs "<profil klasörü>"
// Tarayıcı kapalıyken çalıştırılmalı (açıkken çıkışta dosyanın üzerine yazar).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) process.exit(0)

const ORIGIN = 'http://localhost:5173,*'
const file = join(dir, 'Default', 'Preferences')

let prefs = {}
try {
  if (existsSync(file)) prefs = JSON.parse(readFileSync(file, 'utf8'))
} catch {
  // Bozuk ya da yarım dosya: dokunma, tarayıcı kendisi düzeltir.
  process.exit(0)
}

// Chromium zamanı 1601'den beri mikrosaniye olarak tutar.
const now = String((Date.now() + 11644473600000) * 1000)
const ex = (((prefs.profile ??= {}).content_settings ??= {}).exceptions ??= {})
let changed = false
for (const kind of ['media_stream_mic', 'media_stream_camera']) {
  const slot = (ex[kind] ??= {})
  if (slot[ORIGIN]?.setting !== 1) {
    slot[ORIGIN] = { last_modified: now, setting: 1 }
    changed = true
  }
}

if (changed) {
  mkdirSync(join(dir, 'Default'), { recursive: true })
  writeFileSync(file, JSON.stringify(prefs))
  console.log('Cador: mikrofon ve kamera izni verildi.')
}
