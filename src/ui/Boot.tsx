import { useEffect, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useStore } from '../store'

/**
 * CADOR açılış sekansı.
 *
 * Dört adım, mavi ve yeşil:
 *   1. durum çubuğu — "CADOR SİSTEMİ BAŞLATILIYOR" — altında akan Türkçe
 *      açılış günlüğü ve soldan sağa dolan segmentli çubuk;
 *   2. altıgen halkalar içe doğru kurulur, ortada CADOR adı belirir;
 *   3. yedi ajan sırayla çevrimiçi olur;
 *   4. Cador logosu sönük bir hatlardan tam parlaklığa yanar ve canlı sahneye
 *      geçilir.
 *
 * Tamamı SVG ve CSS: yüklenecek görsel yok, ilk adım asla gecikmez.
 */

const T = { rings: 2400, agents: 4600, logo: 6900 }

const LOG = [
  'ÇEKİRDEK MODÜLLER YÜKLENİYOR ....... TAMAM',
  'TÜRKÇE SES MOTORU .................. TAMAM',
  'HAFIZA VE ESKİ KONUŞMALAR .......... TAMAM',
  'OUTLOOK / CHROME BAĞLANTISI ........ TAMAM',
  'İNTERNET AJANLARI .................. HAZIR',
  'GÜVENLİK KONTROLÜ .................. TAMAM',
]

const AGENTS = ['MÜHENDİSLİK', 'BORSA', 'HAKEDİŞ', 'TEKNOLOJİ', 'DÜNYA', 'GÜNDEM', 'SİSTEM']

type Stage = 'bar' | 'rings' | 'agents' | 'logo'

export function Boot() {
  const phase = useStore((s) => s.phase)
  const reduced = useReducedMotion()
  const [t, setT] = useState(0)

  // Tek saat: açılıştan bu yana geçen milisaniye. setInterval ile gerçek
  // zamana bağlı, böylece pencere arka plandayken de sekans donmaz.
  useEffect(() => {
    if (phase !== 'boot') {
      setT(0)
      return
    }
    const start = Date.now()
    setT(0)
    const id = setInterval(() => setT(Date.now() - start), 50)
    return () => clearInterval(id)
  }, [phase])

  if (phase !== 'boot') return null

  const stage: Stage =
    t >= T.logo ? 'logo' : t >= T.agents ? 'agents' : t >= T.rings ? 'rings' : 'bar'

  const logShown = Math.min(LOG.length, Math.floor((t / T.rings) * (LOG.length + 1)))
  const barPct = Math.min(1, t / (T.rings - 300))

  return (
    <AnimatePresence>
      <motion.div
        className="boot"
        initial={{ opacity: 1 }}
        exit={{ opacity: 0, filter: 'blur(10px)' }}
        transition={{ duration: 0.8 }}
      >
        <div className={`boot-bar ${stage !== 'bar' ? 'boot-bar-dim' : ''}`}>
          <div className="boot-bar-frame">
            <span className="boot-bar-title">
              CADOR SİSTEMİ BAŞLATILIYOR<span className="boot-dots">…</span>
              <span className="boot-cursor" />
            </span>
            <div className="boot-seg">
              {Array.from({ length: 22 }, (_, i) => (
                <span key={i} className="boot-seg-cell" data-on={i / 22 < barPct ? '1' : '0'} />
              ))}
            </div>
          </div>
          <div className="boot-log">
            {LOG.slice(0, logShown).map((l) => (
              <div key={l} className="boot-log-line">
                {l}
              </div>
            ))}
          </div>
        </div>

        <div className="boot-stage">
          {stage === 'rings' && <Rings reduced={!!reduced} />}
          {stage === 'agents' && <Agents reduced={!!reduced} t={t - T.agents} />}
          {stage === 'logo' && <Logo reduced={!!reduced} t={t - T.logo} />}
        </div>
      </motion.div>
    </AnimatePresence>
  )
}

/** Altıgenin köşe noktaları, r yarıçapında. */
const hex = (r: number) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2
    return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`
  }).join(' ')

/* ------------------------------------------------------------------ adım 2 */

function Rings({ reduced }: { reduced: boolean }) {
  const ease = 'easeOut'
  const ring = (r: number, delay: number, dash: string, w = 1) => (
    <motion.polygon
      points={hex(r)}
      className="boot-ring"
      strokeDasharray={dash}
      strokeWidth={w}
      initial={reduced ? { opacity: 1 } : { opacity: 0, rotate: -30, scale: 1.2 }}
      animate={{ opacity: 1, rotate: 0, scale: 1 }}
      transition={{ duration: 0.7, delay, ease }}
    />
  )
  return (
    <svg className="boot-rings" viewBox="-160 -160 320 320">
      <g>
        {ring(150, 0.0, '3 6')}
        {ring(126, 0.08, '40 8 12 8', 1.4)}
        {ring(102, 0.16, '2 4')}
        {ring(80, 0.24, '30 6 6 6', 1.6)}
      </g>
      <motion.text
        x="0"
        y="7"
        className="boot-name"
        initial={reduced ? { opacity: 1 } : { opacity: 0, letterSpacing: '1.4em' }}
        animate={{ opacity: 1, letterSpacing: '0.5em' }}
        transition={{ duration: 0.7, delay: 0.5, ease }}
      >
        CADOR
      </motion.text>
    </svg>
  )
}

/* ------------------------------------------------------------------ adım 3 */

/** Yedi ajan, merkezin etrafında sırayla yanar. */
function Agents({ reduced, t }: { reduced: boolean; t: number }) {
  return (
    <svg className="boot-suit" viewBox="-200 -150 400 300">
      <polygon points={hex(34)} className="boot-wire" />
      <text x="0" y="5" className="boot-tag" textAnchor="middle">
        AJANLAR
      </text>
      {AGENTS.map((name, i) => {
        const a = (Math.PI * 2 * i) / AGENTS.length - Math.PI / 2
        const x = Math.cos(a) * 112
        const y = Math.sin(a) * 100
        const on = reduced || t > i * 270
        return (
          <motion.g
            key={name}
            initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: on ? 1 : 0, scale: on ? 1 : 0.6 }}
            transition={{ duration: 0.4 }}
          >
            <line x1={Math.cos(a) * 36} y1={Math.sin(a) * 34} x2={x * 0.78} y2={y * 0.78} className="boot-wire boot-wire-dim" />
            <polygon points={hex(16)} transform={`translate(${x} ${y})`} className="boot-wire" />
            <circle cx={x} cy={y} r="4" className="boot-agent-dot" />
            <text x={x} y={y + 32} className="boot-tag" textAnchor="middle">
              {name}
            </text>
          </motion.g>
        )
      })}
    </svg>
  )
}

/* ------------------------------------------------------------------ adım 4 */

/** Cador logosu: altıgen, stilize C ve çekirdek, sönükten tam parlaklığa. */
function Logo({ reduced, t }: { reduced: boolean; t: number }) {
  const glow = reduced ? 1 : Math.min(1, Math.max(0, t / 1300))
  const seg = Array.from({ length: 18 }, (_, i) => i)
  return (
    <svg className="boot-reactor" viewBox="-120 -120 240 240" style={{ ['--glow' as string]: glow }}>
      {seg.map((i) => {
        const a = (i / seg.length) * Math.PI * 2 - Math.PI / 2
        const on = i / seg.length < glow * 1.05
        return (
          <line
            key={i}
            x1={Math.cos(a) * 78}
            y1={Math.sin(a) * 78}
            x2={Math.cos(a) * 102}
            y2={Math.sin(a) * 102}
            className={on ? 'boot-r-seg boot-r-on' : 'boot-r-seg'}
          />
        )
      })}
      <polygon points={hex(70)} className="boot-r-tri" />
      <path d="M26 -22a34 34 0 1 0 0 44" className="boot-r-c" />
      <circle cx="0" cy="0" r="9" className="boot-r-core" />
      <text x="0" y="118" className="boot-tag" textAnchor="middle">
        HİZMETİNİZDE
      </text>
    </svg>
  )
}
