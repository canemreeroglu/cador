import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { copyFile, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve as resolvePath } from 'node:path'
import { fetchText } from './net.mjs'
import { cardFor, cardText, emergencyNumbers } from './first-aid-cards.mjs'
import { bankStatus, refreshBank, searchAid, searchBank, searchEncyclopedia } from './bank.mjs'
import { fileRoots, pathProblem } from './policy.mjs'
import { createPilot, pilotTools } from './pilot.mjs'
import { AGENT_IDS, AGENT_LIST, AGENT_SUMMARY } from './agent-list.mjs'

/**
 * CADOR — bilgisayar araçları.
 *
 * Cador'un bu Windows bilgisayarda yapabildikleri: sistem durumu, açık
 * pencereler ve Chrome sekmeleri, uygulama açıp kapatma, ses ve medya, ekran
 * kilidi ve güç, ekran görüntüsü, pano, masaüstü Outlook (gelen kutusu, okuma,
 * arama, gönderme, takvim), yedek klasörleri, izlenen web siteleri, kalıcı
 * hafıza, hatırlatıcılar ve arka plan ajanlarının raporları.
 *
 * Her şey PowerShell üzerinden yapılır. Modelden gelen değerler komut metnine
 * asla yapıştırılmaz: ortam değişkeni olarak geçirilir ve betik onları
 * $env:CADOR_* olarak okur. Böylece bir e-posta konusu ya da bir web sayfasının
 * içinden gelen metin komut olarak çalıştırılamaz.
 */

/** Hafıza, raporlar, ses izi. Cador.bat, yanında "veri" klasörü varsa onu seçer. */
export const CADOR_HOME = process.env.CADOR_HOME || join(homedir(), '.cador')
mkdirSync(CADOR_HOME, { recursive: true })
export const REPORTS_DIR = join(CADOR_HOME, 'reports')
mkdirSync(REPORTS_DIR, { recursive: true })

/** Telefonla dosya alışverişi. Cador.bat D: sürücüsünü seçer; yoksa Belgeler. */
export const SHARE_DIR = process.env.CADOR_SHARE_DIR || join(homedir(), 'Documents', 'Cador Paylasim')
export const TO_PHONE = join(SHARE_DIR, 'Telefona')
export const FROM_PHONE = join(SHARE_DIR, 'Telefondan')
for (const d of [TO_PHONE, FROM_PHONE]) mkdirSync(d, { recursive: true })

export const ROOTS = fileRoots({
  workspace: SHARE_DIR,
  extra: (process.env.JARVIS_FILE_ROOTS ?? homedir()).split(',').map((s) => s.trim()).filter(Boolean),
})
/** Bu yola dokunulamıyorsa nedeni, dokunulabiliyorsa null. */
export const fileProblem = (p) => pathProblem(p, { cwd: homedir(), roots: ROOTS })

const CONFIG_PATH = join(CADOR_HOME, 'config.json')
const MEMORY_PATH = join(CADOR_HOME, 'memory.json')
const REMINDERS_PATH = join(CADOR_HOME, 'reminders.json')

// ---------------------------------------------------------------------------
// Küçük yardımcılar
// ---------------------------------------------------------------------------

function readJson(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return fallback
  }
}
function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2), 'utf8')
}

/**
 * Sahibin kısa tanımı: mesleği, ilgi alanları, ülkesi. Koda yazılmaz; veri
 * klasöründeki profil.txt dosyasından okunur ki kod paylaşılabilsin.
 */
export function ownerProfile() {
  try {
    const text = readFileSync(join(CADOR_HOME, 'profil.txt'), 'utf8').trim().slice(0, 2000)
    if (text) return text
  } catch {
    /* profil yazılmamış */
  }
  return 'Kullanıcının mesleği ve ilgi alanları henüz yazılmamış; konuşmadan öğren.'
}

export function loadConfig() {
  const docs = join(homedir(), 'Documents')
  return {
    backupFolders: [
      join(docs, 'Backup'),
      join(docs, 'Yedek'),
      join(homedir(), 'OneDrive'),
      'D:\\Yedek',
      'D:\\Backup',
    ],
    watchedSites: [],
    knowledgeFolders: [],
    ...readJson(CONFIG_PATH, {}),
  }
}
function saveConfig(cfg) {
  writeJson(CONFIG_PATH, cfg)
}

const PS_PRELUDE =
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8;$OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference="Stop";'

/**
 * Bir PowerShell betiği çalıştırır. `args` ortam değişkeni olarak geçer:
 * { A: 'x' } betikte $env:CADOR_A olur.
 */
export function ps(script, args = {}, timeoutMs = 20000) {
  const env = { ...process.env }
  for (const [k, v] of Object.entries(args)) env[`CADOR_${k}`] = v == null ? '' : String(v)
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_PRELUDE + script],
      { env, timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        const out = String(stdout ?? '').trim()
        if (err) {
          const msg = String(stderr ?? '').trim().split('\n').slice(0, 3).join(' ') || err.message
          resolve({ ok: false, text: `Hata: ${msg}${out ? `\n${out}` : ''}` })
        } else {
          resolve({ ok: true, text: out || 'Tamam.' })
        }
      },
    )
  })
}

const text = (t) => ({ content: [{ type: 'text', text: String(t).slice(0, 12000) }] })
const run = async (script, args, timeoutMs) => text((await ps(script, args, timeoutMs)).text)

const str = (d) => z.string().describe(d)
const optStr = (d) => z.string().optional().catch(undefined).describe(d)
const optNum = (d) =>
  z.union([z.number(), z.string()]).optional().catch(undefined).describe(d)
const optBool = (d) =>
  z.union([z.boolean(), z.string()]).optional().catch(undefined).describe(d)
const num = (v, def) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : def
}
const bool = (v) => v === true || v === 'true' || v === '1' || v === 1

// ---------------------------------------------------------------------------
// PowerShell betikleri
// ---------------------------------------------------------------------------

export const PS_SYSTEM_STATUS = `
$os = Get-CimInstance Win32_OperatingSystem
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$ramUsed = [math]::Round(($os.TotalVisibleMemorySize - $os.FreePhysicalMemory) / $os.TotalVisibleMemorySize * 100)
$up = (Get-Date) - $os.LastBootUpTime
"CPU: %" + $cpu + " | RAM: %" + $ramUsed + " (" + [math]::Round($os.TotalVisibleMemorySize/1MB,1) + " GB)"
"Acik kalma suresi: " + $up.Days + " gun " + $up.Hours + " saat"
Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
  $pct = [math]::Round(($_.Size - $_.FreeSpace) / $_.Size * 100)
  "Disk " + $_.DeviceID + " %" + $pct + " dolu, " + [math]::Round($_.FreeSpace/1GB) + " GB bos"
}
$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue
if ($b) { "Pil: %" + $b.EstimatedChargeRemaining + $(if ($b.BatteryStatus -eq 2) { " (sarj oluyor)" } else { "" }) }
"En cok bellek kullananlar: " + ((Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 5 | ForEach-Object { $_.ProcessName + " " + [math]::Round($_.WorkingSet64/1MB) + "MB" }) -join ", ")
`

const PS_OPEN_WINDOWS = `
Get-Process | Where-Object { $_.MainWindowTitle } | Sort-Object ProcessName | ForEach-Object { $_.ProcessName + ": " + $_.MainWindowTitle }
`

const PS_CHROME_TABS = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$procs = Get-Process chrome, msedge -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }
$tabCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)
$n = 0
foreach ($p in $procs) {
  $win = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
  if (-not $win) { continue }
  "Pencere (" + $p.ProcessName + "): " + $p.MainWindowTitle
  $tabs = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
  foreach ($t in $tabs) { $n++; "  " + $n + ". " + $t.Current.Name }
}
if ($n -eq 0) { "Acik Chrome sekmesi bulunamadi (Chrome kapali ya da simge durumunda olabilir)." }
`

const APP_ALIASES = {
  outlook: 'outlook', chrome: 'chrome', 'google chrome': 'chrome', edge: 'msedge',
  word: 'winword', excel: 'excel', powerpoint: 'powerpnt', 'not defteri': 'notepad',
  notepad: 'notepad', 'hesap makinesi': 'calc', calculator: 'calc', explorer: 'explorer',
  'dosya gezgini': 'explorer', paint: 'mspaint', 'görev yöneticisi': 'taskmgr',
  'gorev yoneticisi': 'taskmgr', 'task manager': 'taskmgr', ayarlar: 'ms-settings:',
  settings: 'ms-settings:', spotify: 'spotify', teams: 'ms-teams', whatsapp: 'whatsapp:',
  'komut istemi': 'cmd', terminal: 'wt', vscode: 'code', 'visual studio code': 'code',
}

const PS_OPEN_APP = `
$name = $env:CADOR_NAME
$alias = $env:CADOR_ALIAS
try {
  if ($alias) { Start-Process $alias; "Acildi: " + $name; return }
} catch {}
$dirs = @("$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs", "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs")
$hit = Get-ChildItem $dirs -Recurse -Include *.lnk, *.url -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -like ("*" + $name + "*") } | Select-Object -First 1
if ($hit) { Start-Process $hit.FullName; "Acildi: " + $hit.BaseName; return }
$app = Get-StartApps | Where-Object { $_.Name -like ("*" + $name + "*") } | Select-Object -First 1
if ($app) { Start-Process ("shell:AppsFolder\\" + $app.AppID); "Acildi: " + $app.Name; return }
Start-Process $name
"Acildi: " + $name
`

const PS_CLOSE_APP = `
$name = $env:CADOR_NAME
$ps = Get-Process | Where-Object { $_.ProcessName -like ("*" + $name + "*") -or $_.MainWindowTitle -like ("*" + $name + "*") }
if (-not $ps) { "Calisan bir '" + $name + "' bulunamadi."; return }
foreach ($p in $ps) { if ($p.MainWindowHandle -ne 0) { [void]$p.CloseMainWindow() } }
Start-Sleep -Milliseconds 1500
if ($env:CADOR_FORCE -eq "1") { $ps | Where-Object { -not $_.HasExited } | Stop-Process -Force -ErrorAction SilentlyContinue }
"Kapatildi: " + (($ps | Select-Object -ExpandProperty ProcessName -Unique) -join ", ")
`

const PS_KEYS = `
$sh = New-Object -ComObject WScript.Shell
$code = [int]$env:CADOR_KEY
$times = [int]$env:CADOR_TIMES
for ($i = 0; $i -lt $times; $i++) { $sh.SendKeys([char]$code) }
"Tamam."
`

const PS_SCREENSHOT = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save($env:CADOR_PATH, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
$env:CADOR_PATH
`

const PS_OUTLOOK_INBOX = `
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace("MAPI")
$inbox = $ns.GetDefaultFolder(6)
$items = $inbox.Items
$items.Sort("[ReceivedTime]", $true)
$max = [int]$env:CADOR_COUNT
$unreadOnly = $env:CADOR_UNREAD -eq "1"
"Okunmamis: " + $inbox.UnReadItemCount
$i = 0
foreach ($m in $items) {
  if ($m.Class -ne 43) { continue }
  if ($unreadOnly -and -not $m.UnRead) { continue }
  $i++
  $flag = $(if ($m.UnRead) { "[YENI] " } else { "" })
  $imp = $(if ($m.Importance -eq 2) { "[ONEMLI] " } else { "" })
  "" + $i + ". " + $flag + $imp + $m.ReceivedTime.ToString("dd.MM HH:mm") + " | " + $m.SenderName + " | " + $m.Subject + " | id=" + $m.EntryID
  if ($i -ge $max) { break }
}
if ($i -eq 0) { "Listelenecek mail yok." }
`

const PS_OUTLOOK_READ = `
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace("MAPI")
$m = $ns.GetItemFromID($env:CADOR_ID)
"Kimden: " + $m.SenderName + " <" + $m.SenderEmailAddress + ">"
"Kime: " + $m.To
"Tarih: " + $m.ReceivedTime.ToString("dd.MM.yyyy HH:mm")
"Konu: " + $m.Subject
"Ekler: " + $m.Attachments.Count
""
$body = $m.Body
if ($body.Length -gt 6000) { $body = $body.Substring(0, 6000) + " ..." }
$body
if ($env:CADOR_MARK -eq "1") { $m.UnRead = $false; $m.Save() }
`

const PS_OUTLOOK_SEARCH = `
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace("MAPI")
$inbox = $ns.GetDefaultFolder(6)
$q = $env:CADOR_Q.ToLower()
$items = $inbox.Items
$items.Sort("[ReceivedTime]", $true)
$i = 0; $seen = 0
foreach ($m in $items) {
  if ($m.Class -ne 43) { continue }
  $seen++
  if ($seen -gt 1500) { break }
  if (($m.Subject + " " + $m.SenderName).ToLower().Contains($q)) {
    $i++
    "" + $i + ". " + $m.ReceivedTime.ToString("dd.MM HH:mm") + " | " + $m.SenderName + " | " + $m.Subject + " | id=" + $m.EntryID
    if ($i -ge 15) { break }
  }
}
if ($i -eq 0) { "Eslesen mail bulunamadi." }
`

const PS_OUTLOOK_SEND = `
$ol = New-Object -ComObject Outlook.Application
$m = $ol.CreateItem(0)
$m.To = $env:CADOR_TO
if ($env:CADOR_CC) { $m.CC = $env:CADOR_CC }
$m.Subject = $env:CADOR_SUBJECT
$m.Body = $env:CADOR_BODY
if ($env:CADOR_SEND -eq "1") { $m.Send(); "Gonderildi: " + $env:CADOR_TO } else { $m.Save(); $m.Display(); "Taslak olusturuldu ve Outlook'ta acildi." }
`

const PS_OUTLOOK_REPLY = `
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace("MAPI")
$orig = $ns.GetItemFromID($env:CADOR_ID)
$r = $(if ($env:CADOR_ALL -eq "1") { $orig.ReplyAll() } else { $orig.Reply() })
$r.Body = $env:CADOR_BODY + [Environment]::NewLine + [Environment]::NewLine + $r.Body
if ($env:CADOR_SEND -eq "1") { $r.Send(); "Yanit gonderildi." } else { $r.Save(); $r.Display(); "Yanit taslagi Outlook'ta acildi." }
`

const PS_OUTLOOK_CALENDAR = `
$ol = New-Object -ComObject Outlook.Application
$ns = $ol.GetNamespace("MAPI")
$cal = $ns.GetDefaultFolder(9).Items
$cal.IncludeRecurrences = $true
$cal.Sort("[Start]")
$from = (Get-Date).Date
$to = $from.AddDays([int]$env:CADOR_DAYS)
$filter = "[Start] >= '" + $from.ToString("g") + "' AND [Start] < '" + $to.ToString("g") + "'"
$i = 0
foreach ($a in $cal.Restrict($filter)) {
  $i++
  $a.Start.ToString("ddd dd.MM HH:mm") + " - " + $a.End.ToString("HH:mm") + " | " + $a.Subject + $(if ($a.Location) { " @ " + $a.Location } else { "" })
  if ($i -ge 30) { break }
}
if ($i -eq 0) { "Bu aralikta takvimde etkinlik yok." }
`

const PS_CLIPBOARD_GET = `Get-Clipboard -Raw`
const PS_CLIPBOARD_SET = `Set-Clipboard -Value $env:CADOR_TEXT; "Panoya kopyalandi."`

export const PS_BACKUPS = `
$folders = $env:CADOR_FOLDERS -split "\\|"
foreach ($f in $folders) {
  if (-not $f) { continue }
  if (-not (Test-Path $f)) { continue }
  $files = Get-ChildItem $f -Recurse -File -ErrorAction SilentlyContinue
  $count = ($files | Measure-Object).Count
  $size = [math]::Round((($files | Measure-Object Length -Sum).Sum) / 1GB, 2)
  $last = $files | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $age = $(if ($last) { [math]::Round(((Get-Date) - $last.LastWriteTime).TotalDays, 1) } else { -1 })
  $f + " | " + $count + " dosya, " + $size + " GB | son degisiklik: " + $(if ($last) { $last.LastWriteTime.ToString("dd.MM.yyyy HH:mm") + " (" + $age + " gun once) " + $last.Name } else { "bos" })
}
$fh = Get-CimInstance -Namespace root/Microsoft/Windows/FileHistory -ClassName MSFT_FhConfigInfo -ErrorAction SilentlyContinue
if ($fh) { "Windows Dosya Gecmisi: acik" }
"---"
`

const PS_TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$t = [Security.SecurityElement]::Escape($env:CADOR_TITLE)
$b = [Security.SecurityElement]::Escape($env:CADOR_BODY)
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast scenario='reminder'><visual><binding template='ToastGeneric'><text>" + $t + "</text><text>" + $b + "</text></binding></visual><audio src='ms-winsoundevent:Notification.Reminder'/></toast>")
$toast = New-Object Windows.UI.Notifications.ToastNotification $xml
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("Microsoft.Windows.Explorer").Show($toast)
"Bildirim gosterildi."
`

// ---------------------------------------------------------------------------
// İzlenen siteler
// ---------------------------------------------------------------------------

function pageText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function checkWatchedSites() {
  const cfg = loadConfig()
  const lines = []
  let changed = 0
  for (const site of cfg.watchedSites) {
    try {
      const { text: html } = await fetchText(site.url, { maxBytes: 3_000_000, timeoutMs: 15000 })
      const body = pageText(html)
      const hash = createHash('sha256').update(body).digest('hex')
      const now = new Date().toISOString()
      if (site.hash && site.hash !== hash) {
        changed++
        lines.push(`DEGISTI: ${site.label || site.url} (son kontrol ${site.checkedAt ?? '-'}) — ${body.slice(0, 300)}`)
      } else {
        lines.push(`Degisiklik yok: ${site.label || site.url}`)
      }
      site.hash = hash
      site.checkedAt = now
    } catch (err) {
      lines.push(`Ulasilamadi: ${site.label || site.url} (${err.message})`)
    }
  }
  saveConfig(cfg)
  if (!cfg.watchedSites.length) lines.push('Izlenen site yok. "Su siteyi izle" diyerek eklenebilir.')
  return { changed, text: lines.join('\n') }
}

// ---------------------------------------------------------------------------
// Hatırlatıcılar — süreç yeniden başlasa da dosyadan geri yüklenir.
// ---------------------------------------------------------------------------

const timers = new Map()

function armReminder(r) {
  const delay = Math.max(0, new Date(r.at).getTime() - Date.now())
  if (delay > 2 ** 31 - 1) return
  const t = setTimeout(() => {
    void ps(PS_TOAST, { TITLE: 'Cador hatırlatıyor', BODY: r.text })
    const list = readJson(REMINDERS_PATH, []).filter((x) => x.id !== r.id)
    writeJson(REMINDERS_PATH, list)
    timers.delete(r.id)
  }, delay)
  timers.set(r.id, t)
}

for (const r of readJson(REMINDERS_PATH, [])) armReminder(r)

// ---------------------------------------------------------------------------
// Konuşma hafızası — her soru ve yanıt kaydedilir, yeni oturum son konuşmaları
// ve kayıtlı bilgileri bilerek başlar.
// ---------------------------------------------------------------------------

const CONVERSATIONS_PATH = join(CADOR_HOME, 'conversations.jsonl')

export function logExchange(user, reply) {
  if (!user || !reply) return
  try {
    const line = JSON.stringify({ at: new Date().toISOString(), user, cador: reply })
    writeFileSync(CONVERSATIONS_PATH, line + '\n', { flag: 'a', encoding: 'utf8' })
  } catch {
    /* hafıza yazılamadıysa konuşma yine de sürer */
  }
}

function readConversations() {
  try {
    return readFileSync(CONVERSATIONS_PATH, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l)
        } catch {
          return null
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n) + '…' : String(s))
const when = (iso) =>
  new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Yerel (küçük) model için sabit bağlam. */
export function localMemory() {
  return [
    `Şu an: ${new Date().toLocaleString('tr-TR', { dateStyle: 'full', timeStyle: 'short' })}.`,
    ownerProfile(),
  ].join('\n')
}

/**
 * Kayıtlı bilgilerden yalnızca soruyla ilgili olanlar. Küçük model hepsini
 * birden görünce ilgisiz bir notu yanıta karıştırıyor.
 */
export function relevantNotes(question) {
  const words = (s) => new Set(String(s).toLocaleLowerCase('tr').match(/[\p{L}\p{N}]{4,}/gu)?.map((w) => w.slice(0, 6)) ?? [])
  const asked = words(question)
  return readJson(MEMORY_PATH, [])
    .filter((m) => [...words(m.note)].some((w) => asked.has(w) && !/^(kullan|cador|yanıt)/.test(w)))
    .slice(-6)
    .map((m) => clip(m.note, 250))
}

/** Sistem talimatına eklenen hafıza bölümü. */
export function memoryContext() {
  const notes = readJson(MEMORY_PATH, []).slice(-80)
  const recent = readConversations().slice(-30)
  const parts = [
    `\nHAFIZA. Şu an: ${new Date().toLocaleString('tr-TR', { dateStyle: 'full', timeStyle: 'short' })}.`,
  ]
  if (notes.length) {
    parts.push('Kullanıcı hakkında bildiklerin (remember ile kaydedildi):')
    parts.push(...notes.map((m) => `- ${m.note}`))
  }
  if (recent.length) {
    parts.push('Son konuşmalarınız (eskiden yeniye). Bunları biliyormuş gibi davran, gerekirse bağlantı kur:')
    parts.push(...recent.map((c) => `- [${when(c.at)}] Kullanıcı: ${clip(c.user, 200)} | Sen: ${clip(c.cador, 200)}`))
  }
  parts.push(
    'Daha eski konuşmalar için search_conversations kullan. Kullanıcı hakkında yeni ve kalıcı bir şey öğrendiğinde (tercih, kişi, proje, hedef) sormadan remember ile kaydet.\n',
  )
  return parts.join('\n')
}

// ---------------------------------------------------------------------------
// Ajan raporları
// ---------------------------------------------------------------------------

export function readReports(only) {
  const out = []
  for (const id of AGENT_IDS) {
    if (only && only !== id) continue
    const r = readJson(join(REPORTS_DIR, `${id}.json`), null)
    if (!r) {
      out.push(`## ${id}: henuz rapor yok (ajan ilk turunu bekliyor).`)
      continue
    }
    out.push(`## ${r.name} — guncelleme: ${r.updatedAt}${r.alert ? ' — ACIL' : ''}\n${r.text}`)
  }
  return out.join('\n\n')
}

/** Arayüzdeki ajan kartları ve sistem göstergeleri için kısa özet. */
export function cadorDashboard() {
  const names = Object.fromEntries(AGENT_LIST.map((a) => [a.id, a.label]))
  const agents = AGENT_IDS.map((id) => {
    const r = readJson(join(REPORTS_DIR, `${id}.json`), null)
    const lines = r
      ? String(r.text)
          .split('\n')
          .map((l) => l.replace(/^[\s\-*•#\d.]+/, '').replaceAll('**', '').trim())
          .filter((l) => l && !/^\**(sistem|outlook|yedekler|izlenen siteler|türkiye|teknoloji|güvenlik|fırsatlar)\s*:?\**$/i.test(l))
      : []
    return {
      id,
      label: names[id],
      updatedAt: r?.updatedAt ?? null,
      alert: Boolean(r?.alert),
      headline: lines[0] ?? 'İlk rapor hazırlanıyor…',
    }
  })
  const sys = readJson(join(REPORTS_DIR, 'sistem.json'), null)
  const t = String(sys?.text ?? '')
  const cpu = /CPU: %(\d+)/.exec(t)
  const ram = /RAM: %(\d+)/.exec(t)
  const disks = [...t.matchAll(/Disk (\S+) %(\d+) dolu/g)].map((m) => ({ name: m[1], used: Number(m[2]) }))
  const unread = /Outlook okunmamis: (\d+)/.exec(t)
  return {
    agents,
    system: {
      cpu: cpu ? Number(cpu[1]) : null,
      ram: ram ? Number(ram[1]) : null,
      disks,
      unread: unread ? Number(unread[1]) : null,
    },
  }
}

const openApp = (name) => ps(PS_OPEN_APP, { NAME: name, ALIAS: APP_ALIASES[String(name).toLowerCase().trim()] ?? '' })
const openUrl = (url) => ps('try { Start-Process chrome $env:CADOR_URL } catch { Start-Process $env:CADOR_URL }; "Acildi."', { URL: url })

/** Ekran, fare ve klavye. Tek örnek: iki oturum aynı fareyi çekiştirmesin. */
export const pilot = createPilot({ openApp: async (name) => (await openApp(name)).text, openUrl })

// ---------------------------------------------------------------------------
// MCP sunucusu
// ---------------------------------------------------------------------------

/**
 * @param {{ refreshAgents?: (id?: string) => Promise<string> }} hooks
 */
export function cadorServer(hooks = {}) {
  return createSdkMcpServer({
    name: 'cador_pc',
    version: '1.0.0',
    instructions:
      "Cador'un bu Windows bilgisayardaki elleri: uygulamalar, Outlook, Chrome " +
      'sekmeleri, sistem, yedekler, izlenen siteler, hafıza, hatırlatıcı ve ' +
      'arka plan ajanlarının raporları.',
    alwaysLoad: true,
    tools: cadorTools(hooks),
  })
}

/** Araçların kendisi. Çevrimdışı beyin de (local.mjs) aynı listeden seçer. */
export function cadorTools(hooks = {}) {
  return [
      tool('get_system_status', 'CPU, RAM, disk doluluğu, pil, açık kalma süresi ve en çok bellek kullanan programlar.', {}, async () =>
        run(PS_SYSTEM_STATUS)),

      tool('list_open_windows', 'Açık programlar ve pencere başlıkları (Outlook, Chrome, Word vb.).', {}, async () =>
        run(PS_OPEN_WINDOWS)),

      tool('list_chrome_tabs', "Kullanıcının Chrome/Edge pencerelerindeki tüm sekmelerin başlıkları. 'Açık sayfalarım', 'yedek sayfalar', 'sekmeler' sorularında kullan.", {}, async () =>
        run(PS_CHROME_TABS, {}, 30000)),

      tool('open_app', "Bir uygulamayı açar: 'outlook', 'chrome', 'word', 'excel', 'hesap makinesi', 'spotify' ya da Başlat menüsündeki herhangi bir adı.", { name: str('Uygulamanın adı') }, async (a) => {
        return text((await openApp(a.name)).text)
      }),

      tool('close_app', 'Bir uygulamayı kapatır (önce nazikçe; force=true ise zorla).', { name: str('Uygulama ya da pencere adı'), force: optBool('Zorla kapat') }, async (a) =>
        run(PS_CLOSE_APP, { NAME: a.name, FORCE: bool(a.force) ? '1' : '0' })),

      tool('open_url', "Bir adresi kullanıcının kendi Chrome'unda açar.", { url: str('Tam adres, https://...') }, async (a) => {
        if (!/^https?:\/\//i.test(String(a.url))) return text('Yalnızca http/https adresleri açılabilir.')
        return text((await openUrl(a.url)).text)
      }),

      tool('set_volume', 'Sistem sesini ayarlar: level 0-100 ya da mute=true (sessize al / aç).', { level: optNum('0-100 arası ses seviyesi'), mute: optBool('Sessize alma tuşu') }, async (a) => {
        if (bool(a.mute)) return run(PS_KEYS, { KEY: 173, TIMES: 1 })
        const level = Math.max(0, Math.min(100, num(a.level, 50)))
        await ps(PS_KEYS, { KEY: 174, TIMES: 50 })
        return run(PS_KEYS, { KEY: 175, TIMES: Math.round(level / 2) })
      }),

      tool('media_control', 'Müzik/video kontrolü: play_pause, next, previous.', { action: z.enum(['play_pause', 'next', 'previous']).describe('Eylem') }, async (a) =>
        run(PS_KEYS, { KEY: { play_pause: 179, next: 176, previous: 177 }[a.action], TIMES: 1 })),

      tool('lock_screen', 'Bilgisayarı kilitler.', {}, async () =>
        run('rundll32.exe user32.dll,LockWorkStation; "Kilitlendi."')),

      tool('power_action', 'Kapat, yeniden başlat, uyku ya da bekleyen kapatmayı iptal et. Kapatma/yeniden başlatma 60 saniye sonra olur ve cancel ile durdurulabilir. Yalnızca kullanıcı açıkça isterse kullan.', { action: z.enum(['shutdown', 'restart', 'sleep', 'cancel']).describe('Eylem') }, async (a) => {
        const s = {
          shutdown: 'shutdown /s /t 60; "Bilgisayar 60 saniye icinde kapanacak."',
          restart: 'shutdown /r /t 60; "Bilgisayar 60 saniye icinde yeniden baslayacak."',
          sleep: 'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState("Suspend", $false, $false) | Out-Null; "Uykuya geciliyor."',
          cancel: 'shutdown /a; "Kapatma iptal edildi."',
        }[a.action]
        return run(s)
      }),

      tool('take_screenshot', 'Tüm ekranın görüntüsünü alır ve dosya yolunu döndürür (blade ile gösterilebilir).', {}, async () => {
        const path = join(tmpdir(), `cador-ekran-${Date.now()}.png`)
        return run(PS_SCREENSHOT, { PATH: path })
      }),

      // --- Ekran, fare ve klavye (pilot.mjs) ----------------------------------
      ...pilotTools(pilot),

      tool('read_clipboard', 'Panodaki metni okur.', {}, async () => run(PS_CLIPBOARD_GET)),
      tool('write_clipboard', 'Metni panoya kopyalar.', { text: str('Kopyalanacak metin') }, async (a) =>
        run(PS_CLIPBOARD_SET, { TEXT: a.text })),

      // --- Outlook (masaüstü) ---------------------------------------------
      tool('list_outlook_inbox', "Masaüstü Outlook gelen kutusu: en yeni mailler, okunmamış sayısı. Her satırda okumak için 'id' var.", { count: optNum('Kaç mail (varsayılan 10)'), unread_only: optBool('Sadece okunmamışlar') }, async (a) =>
        run(PS_OUTLOOK_INBOX, { COUNT: Math.min(50, num(a.count, 10)), UNREAD: bool(a.unread_only) ? '1' : '0' }, 45000)),

      tool('read_outlook_mail', 'Bir Outlook mailinin tamamını okur (id: list/search sonucundaki id).', { id: str('Mail id'), mark_read: optBool('Okundu olarak işaretle') }, async (a) =>
        run(PS_OUTLOOK_READ, { ID: a.id, MARK: bool(a.mark_read) ? '1' : '0' }, 45000)),

      tool('search_outlook', 'Outlook gelen kutusunda konu ya da gönderen adına göre arar.', { query: str('Aranacak kelime') }, async (a) =>
        run(PS_OUTLOOK_SEARCH, { Q: a.query }, 60000)),

      tool('list_outlook_calendar', 'Outlook takvimindeki etkinlikler, bugünden itibaren.', { days: optNum('Kaç gün (varsayılan 1)') }, async (a) =>
        run(PS_OUTLOOK_CALENDAR, { DAYS: Math.min(30, num(a.days, 1)) }, 45000)),

      tool('send_outlook_mail', "Outlook ile yeni mail. send=false (varsayılan) taslağı Outlook'ta açar; send=true doğrudan gönderir. Göndermeden önce alıcıyı ve özeti kullanıcıya söyle ve onay al.", { to: str('Alıcı adresleri, ; ile ayrılmış'), subject: str('Konu'), body: str('Metin'), cc: optStr('CC'), send: optBool('Doğrudan gönder') }, async (a) =>
        run(PS_OUTLOOK_SEND, { TO: a.to, CC: a.cc ?? '', SUBJECT: a.subject, BODY: a.body, SEND: bool(a.send) ? '1' : '0' }, 45000)),

      tool('reply_outlook_mail', 'Bir maile yanıt. send=false taslak açar, send=true gönderir. Göndermeden önce onay al.', { id: str('Mail id'), body: str('Yanıt metni'), reply_all: optBool('Herkese yanıtla'), send: optBool('Doğrudan gönder') }, async (a) =>
        run(PS_OUTLOOK_REPLY, { ID: a.id, BODY: a.body, ALL: bool(a.reply_all) ? '1' : '0', SEND: bool(a.send) ? '1' : '0' }, 45000)),

      // --- Yedekler ve izlenen siteler ---------------------------------------
      tool('check_backups', 'Yedek klasörlerini kontrol eder: dosya sayısı, boyut, son yedeğin tarihi.', {}, async () => {
        const cfg = loadConfig()
        return run(PS_BACKUPS, { FOLDERS: cfg.backupFolders.join('|') }, 90000)
      }),

      tool('add_backup_folder', 'Kontrol edilecek yedek klasörlerine yeni bir klasör ekler.', { path: str('Klasör yolu') }, async (a) => {
        const cfg = loadConfig()
        if (!cfg.backupFolders.includes(a.path)) cfg.backupFolders.push(a.path)
        saveConfig(cfg)
        return text(`Eklendi. Yedek klasörleri: ${cfg.backupFolders.join(', ')}`)
      }),

      tool('watch_site', 'Bir web sitesini izleme listesine ekler; değişince arka plan ajanı fark eder.', { url: str('Adres'), label: optStr('Kısa ad') }, async (a) => {
        const cfg = loadConfig()
        if (!cfg.watchedSites.some((s) => s.url === a.url)) cfg.watchedSites.push({ url: a.url, label: a.label ?? '' })
        saveConfig(cfg)
        return text(`İzleniyor: ${a.url}. Toplam ${cfg.watchedSites.length} site.`)
      }),

      tool('check_watched_sites', 'İzlenen sitelerde son kontrolden beri değişiklik var mı bakar.', {}, async () =>
        text((await checkWatchedSites()).text)),

      // --- Hafıza ve hatırlatıcı ---------------------------------------------
      tool('remember', "Kullanıcı hakkında kalıcı bir bilgi kaydeder ('bunu hatırla', tercihler, kişiler, alışkanlıklar). Öğrendiğin önemli şeyleri kendiliğinden de kaydet.", { note: str('Hatırlanacak bilgi') }, async (a) => {
        const mem = readJson(MEMORY_PATH, [])
        mem.push({ note: a.note, at: new Date().toISOString() })
        writeJson(MEMORY_PATH, mem.slice(-500))
        return text('Kaydedildi.')
      }),

      tool('get_memory', 'Kullanıcı hakkında kayıtlı bilgileri getirir; query verilirse filtreler.', { query: optStr('Filtre kelimesi') }, async (a) => {
        const mem = readJson(MEMORY_PATH, [])
        const q = String(a.query ?? '').toLowerCase()
        const hits = q ? mem.filter((m) => m.note.toLowerCase().includes(q)) : mem
        return text(hits.length ? hits.slice(-60).map((m) => `- ${m.note}`).join('\n') : 'Kayıtlı bilgi yok.')
      }),

      tool('search_conversations', 'Kullanıcıyla geçmiş tüm konuşmalarda arar ("geçen hafta ne konuşmuştuk", "o chiller meselesi").', { query: str('Aranacak kelime') }, async (a) => {
        const q = String(a.query).toLowerCase()
        const hits = readConversations().filter((c) => `${c.user} ${c.cador}`.toLowerCase().includes(q))
        return text(
          hits.length
            ? hits.slice(-25).map((c) => `- [${when(c.at)}] Kullanıcı: ${clip(c.user, 300)} | Cador: ${clip(c.cador, 400)}`).join('\n')
            : 'Bu konuda eski bir konuşma bulunamadı.',
        )
      }),

      tool('set_reminder', 'Hatırlatıcı kurar: belirtilen dakika sonra Windows bildirimi gösterir.', { minutes: optNum('Kaç dakika sonra'), text: str('Hatırlatılacak şey') }, async (a) => {
        const minutes = Math.max(1, num(a.minutes, 10))
        const r = { id: `r${Date.now()}`, at: new Date(Date.now() + minutes * 60000).toISOString(), text: a.text }
        writeJson(REMINDERS_PATH, [...readJson(REMINDERS_PATH, []), r])
        armReminder(r)
        return text(`Hatırlatıcı ${minutes} dakika sonraya kuruldu.`)
      }),

      tool('list_reminders', 'Bekleyen hatırlatıcıları listeler.', {}, async () => {
        const list = readJson(REMINDERS_PATH, [])
        return text(list.length ? list.map((r) => `- ${new Date(r.at).toLocaleString('tr-TR')}: ${r.text}`).join('\n') : 'Bekleyen hatırlatıcı yok.')
      }),

      // --- Ajanlar ------------------------------------------------------------
      tool('get_agent_reports', `Arka planda çalışan ${AGENT_IDS.length} uzman ajanın son raporları: ${AGENT_SUMMARY}. Haber, gündem, piyasa, sektör ya da 'ne var ne yok' sorularında ÖNCE bunu kullan — anında gelir.`, { agent: z.enum(AGENT_IDS).optional().catch(undefined).describe('Tek ajan; boşsa hepsi') }, async (a) =>
        text(readReports(a.agent))),

      tool('refresh_agents', 'Bir ajanı (ya da hepsini) şimdi yeniden çalıştırır. Rapor eskiyse ya da kullanıcı en güncelini isterse kullan; 30-90 saniye sürer.', { agent: z.enum(AGENT_IDS).optional().catch(undefined).describe('Tek ajan; boşsa hepsi') }, async (a) =>
        text(hooks.refreshAgents ? await hooks.refreshAgents(a.agent) : 'Ajanlar kapalı.')),

      // --- Bilgi bankası --------------------------------------------------------
      tool('search_knowledge', "Kullanıcının kendi iş belgelerinin İÇİNDE arar (hakediş, keşif, metraj, sözleşme, teknik şartname, yazışma; PDF, Excel, Word). Anlama ve kelimeye göre bulur, ilgili metni dosya adı ve sayfasıyla döndürür. Proje, firma, miktar, tutar, malzeme ya da 'belgelerimde' sorularında önce bunu kullan. Yanıtta hangi dosyadan aldığını söyle.", { query: str('Aranan bilgi, tam cümle ya da anahtar kelimeler'), folder: optStr('Yalnızca yolunda bu geçen dosyalar, örneğin proje adı') }, async (a) => {
        const hits = await searchBank({ query: a.query, folder: a.folder }).catch((err) => err)
        if (hits instanceof Error) return text(`Bilgi bankası kullanılamıyor: ${hits.message}`)
        const open = hits.filter((h) => !fileProblem(h.path))
        if (!open.length) return text('Bilgi bankasında bu konuda bir şey bulunamadı.')
        return text(open.map((h) => `### ${h.path}${h.loc ? ` — ${h.loc}` : ''} (${new Date(h.at).toLocaleDateString('tr-TR')}${h.copies ? `, ${h.copies} kopyası daha var` : ''})\n${h.text}`).join('\n\n'))
      }),

      tool('search_first_aid', 'Resmî ilk yardım ve afet kaynaklarında arar (MEB İlk Yardım Merkezi, Sağlık Bakanlığı müfredatı, Resuscitation Council UK 2025, afet eğitimi). Yaralanma, bayılma, kalp krizi, inme, kanama, boğulma, yanık, zehirlenme, kırık, nöbet, deprem, yangın gibi HER acil durumda hemen bunu kullan.', { query: str('Durum, örneğin "bilinci kapalı nefes almıyor"') }, async (a) => {
        const card = cardFor(a.query)
        const hits = await searchAid({ query: a.query, limit: card ? 3 : 5 }).catch(() => [])
        const lead = `ÖNCE: ${emergencyNumbers().call} Yanıtta yalnızca aşağıdaki adımları, sırasıyla ve kısa ver; ekleme yapma. Kart varsa kart esastır: güncel 2025 kılavuzuna göredir, diğer metinlerle çelişirse kartı izle.${card ? `\n\n${cardText(card)}` : ''}`
        return text(hits.length ? `${lead}\n\n${hits.map((h) => `### ${h.path.split(/[\\/]/).pop()}${h.loc ? ` — ${h.loc}` : ''}\n${h.text}`).join('\n\n')}` : card ? lead : `${lead}\nKaynaklarda bu durum bulunamadı; acil servisin yönlendirmesine uyulmalı.`)
      }),

      tool('search_encyclopedia', "Çevrimdışı ansiklopedi (Türkçe Vikipedi'nin tamamı): tarih, sanat, bilim, teknoloji, coğrafya, kişiler, kavramlar. İnternetsiz çalışır. Genel bilgi sorularında, özellikle tarih, sayı ve isim geçiyorsa kullan.", { query: str('Aranan konu ya da soru') }, async (a) => {
        const hits = await searchEncyclopedia({ query: a.query, limit: 5 }).catch((err) => err)
        if (hits instanceof Error) return text(`Ansiklopedi kullanılamıyor: ${hits.message}`)
        if (!hits) return text('Ansiklopedi kurulu değil.')
        return text(hits.length ? hits.map((h) => `### ${h.title} (Vikipedi, ${h.at})\n${h.text}`).join('\n\n') : 'Ansiklopedide bulunamadı.')
      }),

      tool('get_knowledge_status', 'Bilgi bankasının durumu: kaç belge okundu, hangi klasörler, dizinleme sürüyor mu.', {}, async () => {
        const s = await bankStatus().catch((err) => err)
        if (s instanceof Error) return text(`Bilgi bankası kullanılamıyor: ${s.message}`)
        return text(`Durum: ${s.state}. ${s.files} dosya, ${s.unique} farklı okunmuş belge, ${s.chunks} parça (${s.vectors} tanesi anlam dizininde). Metin içermeyen (taranmış ya da çizim) ${s.scanned}, okunamayan ${s.unreadable}. İlk yardım kaynağı: ${s.aid}. Ansiklopedi maddesi: ${s.articles}. Klasörler: ${s.folders.join('; ')}`)
      }),

      tool('add_knowledge_folder', 'Bilgi bankasına bir klasör ekler ve dizinlemeyi başlatır.', { path: str('Klasörün tam yolu') }, async (a) => {
        const problem = fileProblem(a.path)
        if (problem) return text(`Eklenemez: ${problem}`)
        if (!existsSync(a.path) || !statSync(a.path).isDirectory()) return text('Böyle bir klasör yok.')
        const cfg = loadConfig()
        const path = resolvePath(a.path)
        if (!cfg.knowledgeFolders.includes(path)) cfg.knowledgeFolders.push(path)
        saveConfig(cfg)
        void refreshBank()
        return text(`Eklendi: ${path}. Belgeler arka planda okunuyor.`)
      }),

      // --- Dosyalar ve telefon ------------------------------------------------
      tool('search_files', "Bilgisayardaki dosyaları ada göre (content=true ise içeriğe göre de) arar; Windows arama dizinini kullanır, hızlıdır ve internetsiz çalışır. Sonuç: tam yol, tarih, boyut.", { query: str('Dosya adından ya da içeriğinden kelimeler'), content: optBool('İçerikte de ara') }, async (a) =>
        text(await searchFiles(a.query, bool(a.content)))),

      tool('read_text_file', 'Bir metin dosyasını okur (txt, csv, md, json, log).', { path: str('Tam yol') }, async (a) => {
        const problem = fileProblem(a.path)
        if (problem) return text(`Okunamaz: ${problem}`)
        if (!/\.(txt|csv|md|json|log|ini|xml|html?|tsv|srt)$/i.test(a.path)) return text('Bu dosya türü burada okunamıyor; yalnızca düz metin dosyaları.')
        if (statSync(a.path).size > 5e6) return text('Dosya çok büyük.')
        return text((await readFile(a.path, 'utf8')).slice(0, 8000))
      }),

      tool('transfer_file', 'Bir dosyayı başka klasöre kopyalar ya da taşır. Var olan dosyanın üzerine yazmaz. Taşımadan önce kullanıcının açıkça istediğinden emin ol.', { from: str('Kaynak dosyanın tam yolu'), to_folder: str('Hedef klasörün tam yolu'), move: optBool('true ise taşır, yoksa kopyalar') }, async (a) =>
        text(await transferFile(a.from, a.to_folder, bool(a.move)))),

      tool('send_to_phone', "Bir dosyayı kullanıcının telefonuna hazırlar: telefondaki Cador sayfasında 'Telefona gelenler' bölümünde görünür.", { path: str('Dosyanın tam yolu') }, async (a) =>
        text(await transferFile(a.path, TO_PHONE, false))),

      tool('list_phone_files', 'Telefondan gelen ve telefona gönderilmeyi bekleyen dosyalar.', {}, async () =>
        run('foreach ($d in $env:CADOR_A, $env:CADOR_B) { "## " + $d; Get-ChildItem -LiteralPath $d -File | Sort-Object LastWriteTime -Descending | Select-Object -First 30 | ForEach-Object { $_.LastWriteTime.ToString("dd.MM HH:mm") + " | " + $_.FullName } }', { A: FROM_PHONE, B: TO_PHONE })),
  ]
}

const PS_SEARCH = `
$c = New-Object -ComObject ADODB.Connection
$c.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")
$rs = $c.Execute($env:CADOR_SQL)
while (-not $rs.EOF) { $rs.Fields.Item(0).Value + "\`t" + $rs.Fields.Item(1).Value.ToLocalTime().ToString("dd.MM.yyyy HH:mm") + "\`t" + $rs.Fields.Item(2).Value; $rs.MoveNext() }
`

/** Dizin dışında kalan sürücüler için ada göre doğrudan arama. */
const PS_WALK = `
$words = $env:CADOR_Q -split " "
$n = 0
foreach ($root in ($env:CADOR_ROOTS -split "\\|")) {
  if (-not (Test-Path $root)) { continue }
  foreach ($f in [IO.Directory]::EnumerateFiles($root, "*" + $words[0] + "*", [IO.SearchOption]::AllDirectories)) {
    $name = [IO.Path]::GetFileName($f); $ok = $true
    foreach ($w in $words) { if ($name.IndexOf($w, [StringComparison]::CurrentCultureIgnoreCase) -lt 0) { $ok = $false } }
    if ($ok) { $i = Get-Item -LiteralPath $f; $f + "\`t" + $i.LastWriteTime.ToString("dd.MM.yyyy HH:mm") + "\`t" + $i.Length; $n++; if ($n -ge 20) { return } }
  }
}
`

export async function searchFiles(query, content = false) {
  // Yalnızca harf ve rakam: SQL metnine tırnak ya da joker giremez.
  const words = String(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 6)
  if (!words.length) return 'Aranacak kelime yok.'
  const name = words.map((w) => `System.FileName LIKE '%${w}%'`).join(' AND ')
  const body = content ? ` OR CONTAINS(System.Search.Contents, '${words.map((w) => `"${w}*"`).join(' AND ')}')` : ''
  const sql = `SELECT TOP 40 System.ItemUrl, System.DateModified, System.Size FROM SystemIndex WHERE SCOPE='file:' AND System.ItemType <> 'Directory' AND (${name}${body}) ORDER BY System.DateModified DESC`
  const parse = (r) => (r.ok && r.text !== 'Tamam.' ? r.text.split(/\r?\n/).map((l) => l.split('\t')).filter((x) => x.length === 3) : [])
  // ItemUrl gerçek yoldur; ItemPathDisplay Türkçe Windows'ta "Kullanıcılar\\Masaüstü"
  // gibi çevrilmiş, açılamayan bir yol verir.
  let hits = parse(await ps(PS_SEARCH, { SQL: sql }, 15000)).map(([u, ...r]) => [u.replace(/^file:\/*/i, '').replaceAll('/', '\\'), ...r])
  if (!hits.length) {
    const near = ['Desktop', 'Documents', 'Downloads'].map((d) => join(homedir(), d))
    hits = parse(await ps(PS_WALK, { Q: words.join(' '), ROOTS: near.join('|') }, 15000))
  }
  const lines = hits
    .filter(([p]) => !fileProblem(p))
    .slice(0, 20)
    .map(([p, d, s]) => `- ${p} | ${d} | ${Math.max(1, Math.round(Number(s) / 1024))} KB`)
  return lines.length ? lines.join('\n') : 'Eşleşen dosya bulunamadı.'
}

/** Kopyalar ya da taşır; hiçbir dosyanın üzerine yazmaz. */
export async function transferFile(from, folder, move) {
  for (const p of [from, folder]) {
    const problem = fileProblem(p)
    if (problem) return `Yapılamadı: ${problem}`
  }
  try {
    if (!statSync(from).isFile()) return 'Yapılamadı: kaynak bir dosya değil.'
    if (!statSync(folder).isDirectory()) return 'Yapılamadı: hedef bir klasör değil.'
    const to = resolvePath(folder, basename(from))
    await copyFile(from, to, constants.COPYFILE_EXCL)
    if (move) await rm(from)
    return `${move ? 'Taşındı' : 'Kopyalandı'}: ${to}`
  } catch (err) {
    if (err.code === 'EEXIST') return 'Yapılamadı: hedefte aynı adlı dosya var.'
    return `Yapılamadı: ${err.message}`
  }
}
