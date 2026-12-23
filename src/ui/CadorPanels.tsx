import { useEffect, useRef, useState } from 'react'
import { BRIDGE_HTTP_URL } from '../config'
import { useStore } from '../store'
import { Panel } from './Panel'

/**
 * Cador'un yan panelleri. Biçim Open Ultron'un HUD'ından uyarlandı
 * (Copyright 2026 Nitish, Apache License 2.0; licenses/OpenUltron-LICENSE.txt).
 *
 * Ajan özetleri 20 saniyede, canlı göstergeler 2 saniyede bir bridge'den okunur.
 */

type Agent = { id: string; label: string; updatedAt: string | null; alert: boolean; headline: string }
type Dash = {
  agents: Agent[]
  system: { cpu: number | null; ram: number | null; disks: { name: string; used: number }[]; unread: number | null }
}

const ICONS: Record<string, string> = {
  meslek: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6',
  borsa: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  hakedis: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3',
  teknoloji: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  dunya: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
  gundem: 'M4 5h16v14H4zM8 9h8M8 13h8M8 17h5',
  sistem: 'M4 4h16v12H4zM9 20h6M12 16v4',
}

type Live = {
  cpu: number | null
  ram: number
  ramUsed: number
  ramTotal: number
  disks: { name: string; used: number }[]
  uptime: number
  health: { score: number | null; items: { name: string; score: number | null; text?: string }[] }
}

/** Bridge'den düzenli okur; ulaşılamazsa eski değeri canlı gibi göstermez. */
function usePoll<T>(path: string, every: number): T | null {
  const [data, setData] = useState<T | null>(null)
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const res = await fetch(`${BRIDGE_HTTP_URL}${path}`, { cache: 'no-store' })
        const next = res.ok ? ((await res.json()) as T) : null
        if (alive) setData(next)
      } catch {
        if (alive) setData(null)
      }
    }
    void load()
    const id = setInterval(load, every)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [path, every])
  return data
}

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

function Meter({ label, pct, value, spark, bad }: {
  label: string
  pct: number | null
  value?: string
  spark?: number[]
  bad?: boolean
}) {
  const v = Math.max(0, Math.min(100, pct ?? 0))
  return (
    <div className={`c-meter ${spark ? 'c-wide' : ''} ${bad ? 'c-bad' : ''}`}>
      <span>{label}</span>
      <b>{pct == null ? '--' : (value ?? `%${pct}`)}</b>
      <div className={spark ? 'c-spark' : 'c-track'}>
        {spark ? (
          <svg viewBox="0 0 59 22" preserveAspectRatio="none" aria-hidden="true">
            <polyline points={spark.map((n, i) => `${60 - spark.length + i},${21 - n * 0.2}`).join(' ')} />
          </svg>
        ) : (
          <i style={{ width: `${v}%` }} />
        )}
      </div>
    </div>
  )
}

function Ring({ score }: { score: number | null }) {
  const len = 2 * Math.PI * 28
  return (
    <div className={`c-ring ${score != null && score < 40 ? 'c-bad' : ''}`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="28" opacity=".18" />
        <circle cx="32" cy="32" r="28" strokeDasharray={`${(len * (score ?? 0)) / 100} ${len}`} />
      </svg>
      <b>{score == null ? '--' : `%${score}`}</b>
      <small>SAĞLIK</small>
    </div>
  )
}

const running = (s: number) => {
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h} sa ${m} dk` : `${m} dk`
}

export function CadorAgents() {
  const data = usePoll<Dash>('/cador/dashboard', 20000)
  const agents = data?.agents.length ? data.agents : PLACEHOLDER
  const alerts = agents.filter((a) => a.alert).length
  return (
    <Panel
      id="ajanlar"
      title="Ajanlar"
      className={alerts ? 'c-alert' : ''}
      summary={alerts ? `${alerts} ACİL` : `${agents.length} çevrimiçi`}
    >
      <ul className="ca-list">
        {agents.map((a) => (
          <li key={a.id} className={a.alert ? 'ca-alert' : ''} title={a.headline}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={ICONS[a.id] ?? ICONS.sistem} />
            </svg>
            <b>{a.label}</b>
            <time>{a.alert ? 'ACİL' : shortTime(a.updatedAt)}</time>
            <span>{a.headline}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

export function CadorClock() {
  const now = useClock()
  return (
    <div className="c-clock">
      <span>{now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
      <small>{now.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric', month: 'long' })}</small>
    </div>
  )
}

export function CadorSystem() {
  const live = usePoll<Live>('/cador/canli', 2000)
  const dash = usePoll<Dash>('/cador/dashboard', 20000)
  const history = useRef<number[]>([])
  const seen = useRef<Live | null>(null)
  const [spark, setSpark] = useState<number[]>([])
  useEffect(() => {
    if (!live || live === seen.current || live.cpu == null) return
    seen.current = live
    history.current = [...history.current, live.cpu].slice(-60)
    setSpark(history.current)
  }, [live])

  const ear = useStore((s) => s.ear)
  const online = useStore((s) => s.online)
  const voice = useStore((s) => s.voice)
  const lock = useStore((s) => s.voiceLock)
  const verdict = useStore((s) => s.voiceVerdict)
  const replyMs = useStore((s) => s.replyMs)
  const connected = useStore((s) => s.connected)
  const unread = dash?.system.unread

  return (
    <Panel id="sistem" title="Sistem" summary={live ? `CPU %${live.cpu ?? '--'} · RAM %${live.ram}` : 'bağlanıyor…'}>
      <div className="c-meters">
        <Meter label="İşlemci" pct={live?.cpu ?? null} spark={spark} bad={(live?.cpu ?? 0) >= 90} />
        <Meter label="Bellek" pct={live?.ram ?? null} value={live ? `${live.ramUsed} / ${live.ramTotal} GB` : ''} bad={(live?.ram ?? 0) >= 90} />
        {(live?.disks ?? []).map((d) => (
          <Meter key={d.name} label={`Disk ${d.name}`} pct={d.used} bad={d.used >= 90} />
        ))}
      </div>
      <div className="c-health">
        <Ring score={live?.health.score ?? null} />
        <div>
          {(live?.health.items ?? []).map((i) => (
            <Meter key={i.name} label={i.name} pct={i.score} value={i.text} bad={i.score != null && i.score < 15} />
          ))}
        </div>
      </div>
      <dl className="c-rows">
        <dt>Beyin</dt><dd>{online ? 'Claude' : 'Yerel model'}</dd>
        <dt>İlk söz</dt><dd>{replyMs == null ? 'henüz yok' : `${(replyMs / 1000).toFixed(1)} sn`}</dd>
        <dt>Kulak</dt><dd>{ear === 'yerel' || !online ? 'Whisper · yerel' : 'Tarayıcı'}</dd>
        <dt>Ses</dt><dd title={voice}>{voice.replace(/\(.*?\)/g, '').trim() || '--'}</dd>
        <dt>Kilit</dt>
        <dd className={lock.locked ? '' : 'c-warn'}>
          {!lock.locked ? 'kapalı' : verdict && !verdict.ok ? 'son ses tanınmadı' : 'yalnızca siz'}
        </dd>
        <dt>Bağlı</dt><dd title={connected.join(', ')}>{!online ? 'internet yok' : connected.join(' · ') || 'Web'}</dd>
        <dt>Outlook</dt><dd>{unread == null ? '--' : `${unread} okunmamış`}</dd>
        <dt>Çalışma</dt><dd>{live ? running(live.uptime) : 'bağlanıyor…'}</dd>
      </dl>
    </Panel>
  )
}

/** "mcp__cador__desktop_act" -> "desktop act" */
const plain = (tool: string) => tool.replace(/^mcp__/, '').replace(/__/g, ' · ').replace(/[_-]/g, ' ')

export function CadorNow({ status }: { status: string }) {
  const actions = useStore((s) => s.actions)
  const active = useStore((s) => s.activeTool)
  return (
    <Panel id="simdi" title="Şimdi" summary={active ? plain(active) : status}>
      <ol className="c-feed">
        {actions.map((a, i) => (
          <li key={`${a.at}-${i}`} className={active && i === 0 ? 'on' : ''}>
            <b>{plain(a.tool)}</b>
            <time>{new Date(a.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</time>
          </li>
        ))}
        {!actions.length && <li className="c-hint">Henüz bir işlem yok.</li>}
      </ol>
    </Panel>
  )
}

const PLACEHOLDER: Agent[] = [
  { id: 'meslek', label: 'MÜHENDİSLİK', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
  { id: 'borsa', label: 'BORSA', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
  { id: 'hakedis', label: 'HAKEDİŞ', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
  { id: 'teknoloji', label: 'TEKNOLOJİ', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
  { id: 'dunya', label: 'DÜNYA', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
  { id: 'gundem', label: 'GÜNDEM', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
  { id: 'sistem', label: 'SİSTEM', updatedAt: null, alert: false, headline: 'Başlatılıyor…' },
]

/** "21.12.2026 11:24:05" -> "11:24" */
function shortTime(s: string | null): string {
  if (!s) return 'BEKLİYOR'
  const m = /(\d{1,2}):(\d{2})/.exec(s)
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : s
}
