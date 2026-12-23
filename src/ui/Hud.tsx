import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useStore, accentFor, type Phase } from '../store'
import { Suggestions } from './Suggestions'
import { BladeSweep, Blades } from './Blades'
import { Effects } from './Effects'
import { Pointer } from './Pointer'
import { GestureGuide } from './GestureGuide'
import { CadorAgents, CadorClock, CadorNow, CadorSystem } from './CadorPanels'
import { CommandBar, press } from './CommandBar'
import { Panel } from './Panel'
import { LOOK_NAMES } from '../lib/look'

const statusText: Record<Phase, string> = {
  offline: 'ÇEVRİMDIŞI',
  boot: 'BAŞLATILIYOR',
  dormant: 'BEKLEMEDE',
  waking: 'ÇEVRİMİÇİ',
  listening: 'DİNLİYOR',
  thinking: 'DÜŞÜNÜYOR',
  tooling: 'ÇALIŞIYOR',
  speaking: 'YANITLIYOR',
}

/** Üstteki düğme: kısayol tuşunun yaptığını yapar. */
function Tool({ k, label, path, on }: { k: string; label: string; path: string; on?: boolean }) {
  return (
    <button
      type="button"
      className={`c-icon ${on ? 'on' : ''}`}
      title={`${label} (${k.toUpperCase()})`}
      aria-label={label}
      onClick={(e) => {
        press({ key: k })
        e.currentTarget.blur()
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
    </button>
  )
}

function Transcript() {
  const turns = useStore((s) => s.turns)
  const box = useRef<HTMLDivElement>(null)
  const last = turns[turns.length - 1]
  useEffect(() => {
    // Yalnızca zaten dipteyse izle: eskiyi okuyanı aşağı çekme.
    const el = box.current
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight
  }, [turns.length, last?.text])
  return (
    <Panel id="konusma" title="Konuşma" className="c-talk" summary={turns.length ? `${turns.length} satır` : ''}>
      <div className="c-log" ref={box}>
        {!turns.length && <p className="c-hint">“Hey Cador” deyin, Boşluk’a basın ya da aşağıya yazın.</p>}
        {turns.slice(-40).map((t) => (
          <p key={t.id} className={`c-line c-${t.role}`}>
            <b>{t.role === 'user' ? 'SİZ' : 'CADOR'}</b>
            {t.role === 'jarvis' ? <DecodeText text={t.text} /> : t.text}
          </p>
        ))}
      </div>
    </Panel>
  )
}

/* ------------------------------------------------------------------ decode */

/**
 * The glyphs the ghost is drawn from. Uppercase, digits and rules only: the
 * point is that the unresolved text reads as *machine*, so lowercase letters
 * and anything with a descender are left out — they look like badly rendered
 * words rather than an unfinished decode.
 */
const GLYPHS = '/\\|<>[]{}=+*#%&$0123456789ABCDEFGHJKLMNPQRSTUVWXYZ'

/** Characters of noise shown ahead of the resolved text. */
const GHOST = 22
/** Repaint interval for the scramble. ~24fps is plenty for glyph noise. */
const FRAME_MS = 42
/** Floor on the resolve rate, characters per second. */
const MIN_RATE = 110
/** The frontier is never allowed to trail the streamed text by longer. */
const MAX_LAG_MS = 420

function scramble(s: string, seed: number) {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    // Whitespace is left alone so word shapes and line breaks hold still while
    // the glyphs underneath churn.
    if (c === ' ' || c === '\n' || c === '\t') {
      out += c
      continue
    }
    out += GLYPHS[(seed * 7919 + i * 104729 + c.charCodeAt(0)) % GLYPHS.length]
  }
  return out
}

/**
 * JARVIS's lines, arriving the way a computer would produce them.
 *
 * The hard part is not the effect, it is that the text underneath is *live*.
 * The store appends a token at a time, so this component re-renders dozens of
 * times a second with a slightly longer string, and the naive implementation —
 * scramble the whole thing, resolve it over N milliseconds — restarts the
 * animation on every token and never finishes decoding anything.
 *
 * So the frontier is a ref and only ever moves forward. Everything behind it
 * has settled and is plain text that will never animate again; a short window
 * ahead of it is noise; the rest is present in the DOM but invisible, which
 * keeps the line wrapping identical to the finished paragraph and means the
 * accessibility tree always holds the real sentence. The rate scales with how
 * far behind the frontier has fallen, so a single token drips and a 300
 * character burst clears inside MAX_LAG_MS — the decode must never be the
 * reason the transcript trails the voice.
 *
 * The rAF loop repaints on a 42ms gate rather than every frame, and stops dead
 * the moment the frontier catches up.
 */
function DecodeText({ text }: { text: string }) {
  const reduced = useReducedMotion()
  const settled = useRef(0)
  const raf = useRef(0)
  const latest = useRef(text)
  const [tick, bump] = useState(0)

  useEffect(() => {
    // The running loop reads the length through this ref rather than through
    // its own closure, so a token landing mid-sweep simply extends the target
    // instead of leaving the loop chasing a length that is already stale.
    latest.current = text

    if (reduced) {
      settled.current = text.length
      return
    }
    if (raf.current || settled.current >= text.length) return

    let prev = performance.now()
    let painted = 0

    const step = (now: number) => {
      // Clamped so a backgrounded tab does not resolve the whole answer in one
      // enormous frame the moment it comes back.
      const dt = Math.min(now - prev, 120) / 1000
      prev = now

      const target = latest.current.length
      const rate = Math.max(MIN_RATE, (target - settled.current) / (MAX_LAG_MS / 1000))
      settled.current = Math.min(target, settled.current + rate * dt)

      if (now - painted >= FRAME_MS) {
        painted = now
        bump((n) => n + 1)
      }

      if (settled.current < latest.current.length) {
        raf.current = requestAnimationFrame(step)
      } else {
        raf.current = 0
        bump((n) => n + 1)
      }
    }
    raf.current = requestAnimationFrame(step)
  }, [text, reduced])

  useEffect(
    () => () => {
      if (raf.current) cancelAnimationFrame(raf.current)
      raf.current = 0
    },
    [],
  )

  const n = Math.floor(settled.current)
  if (reduced || n >= text.length) return <>{text}</>

  return (
    <>
      {text.slice(0, n)}
      <span className="decode-ghost">{scramble(text.slice(n, n + GHOST), tick)}</span>
      <span className="decode-veil">{text.slice(n + GHOST)}</span>
    </>
  )
}

/* --------------------------------------------------------------------- hud */

export function Hud() {
  const phase = useStore((s) => s.phase)
  const caption = useStore((s) => s.caption)
  const activeTool = useStore((s) => s.activeTool)
  const error = useStore((s) => s.error)
  const level = useStore((s) => s.level)
  const bootNote = useStore((s) => s.bootNote)
  const gestures = useStore((s) => s.gestures)
  const looking = useStore((s) => s.looking)
  const lock = useStore((s) => s.voiceLock)
  const online = useStore((s) => s.online)
  const look = useStore((s) => s.look)
  const ui = useStore((s) => s.ui)

  // accentFor folds JARVIS's overrides in over the phase colour, so one
  // variable on the root carries a theme change into every .hud-* rule without
  // a single component knowing a theme exists.
  const colour = accentFor(phase, ui)
  // bootNote yalnızca açılışta doğrudur: ses modelinin indirilmesi.
  const status = phase === 'boot' && bootNote ? bootNote : statusText[phase]

  useEffect(() => {
    // The ground has to be set on the document, not painted here: the HUD sits
    // above the 3D scene, so a background drawn inside it would cover the
    // reactor rather than sit behind it. --bg is what html, body, #root and the
    // boot screen all pin themselves to.
    const root = document.documentElement
    if (ui.background) root.style.setProperty('--bg', ui.background)
    else root.style.removeProperty('--bg')
  }, [ui.background])

  return (
    <div className="hud" style={{ ['--accent' as string]: colour }}>
      {/* First in the tree on purpose. Everything after it is positioned with
          `z-index: auto`, so paint order is document order and the sweep stays
          behind the transcript and the panels without a z-index war. */}
      <BladeSweep />

      <header className="c-top">
        {ui.chrome.brand && (
          <div>
            <div className="c-brand">C·A·D·O·R</div>
            <div className="c-sub">Sinirsel arayüz · {online ? 'çevrimiçi' : 'yerel mod'}</div>
          </div>
        )}
        <div className="c-top-right">
          <CadorClock />
          <Tool k="h" label={`Görünüm: ${LOOK_NAMES[look]}`} path="M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18M3 12h18" on={look === 'insan'} />
          <Tool k="g" label="El kontrolü" path="M8 12V5a1.5 1.5 0 013 0v6M11 10V4a1.5 1.5 0 013 0v6M14 10V6a1.5 1.5 0 013 0v8a7 7 0 01-7 7c-3 0-4-2-6-6a1.6 1.6 0 013-1l1 1" on={gestures} />
          <Tool k="k" label="Ses kilidi" path="M6 11h12v10H6zM9 11V7a3 3 0 016 0v4" on={lock.locked} />
          <Tool k="p" label="Telefon" path="M7 2h10v20H7zM11 19h2" />
        </div>
      </header>

      {ui.chrome.systems && (
        <div className="c-side c-left">
          {ui.chrome.transcript && <Transcript />}
          <CadorAgents />
        </div>
      )}
      <div className="c-side c-right">
        <CadorSystem />
        <CadorNow status={status} />
      </div>

      <div className={`c-status ${look === 'insan' ? 'c-pill' : ''}`} role="status">
        <span className="dot" style={{ transform: `scale(${1 + level})` }} />
        {status}
      </div>

      <AnimatePresence>
        {activeTool && ui.chrome.toolBadge && (
          <motion.div
            className="tool-badge"
            // Anchored to the TOP of the frame, not the middle. The old home was
            // viewport-centre plus a fixed drop, which on a tall or square
            // window landed the headline straight on top of the bottom
            // transcript — two elements pinned to different edges of the screen
            // were always going to meet somewhere. Up here it sits in its own
            // band with the rest of the status chrome and can never collide with
            // the log. Framer owns `transform` on an animated element, so the
            // centring (x: -50%) lives in these props, not the stylesheet.
            initial={{ opacity: 0, x: '-50%', y: -8, filter: 'blur(6px)' }}
            animate={{ opacity: 1, x: '-50%', y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, x: '-50%', y: -8, filter: 'blur(6px)' }}
            transition={{ type: 'spring', stiffness: 300, damping: 26 }}
          >
            <span className="tool-kicker">
              <span className="spinner" />
              çalışıyor
            </span>
            <span className="tool-name">{activeTool.replace(/[_-]/g, ' ')}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {caption && (
          <motion.div
            className="caption"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            {caption}
          </motion.div>
        )}
      </AnimatePresence>

      {/* The one surface. Panels used to sit alongside this as a second place
          for things to appear, which meant two places to look and a decision
          the model had to make on grounds it could not know. Everything renders
          here now; Panels.tsx is unmounted rather than deleted so the design
          system it documents stays findable. */}
      <Blades />

      {ui.chrome.suggestions && <Suggestions />}

      {error && <div className="error">{error}</div>}

      <CommandBar />
      <footer className="hud-bottom">
        {!lock.locked && 'alkış ya da '}“hey cador” · <kbd>Boşluk</kbd> konuş · <kbd>Esc</kbd> sus · <kbd>H</kbd> görünüm · <kbd>G</kbd> el · <kbd>K</kbd> kilit · <kbd>P</kbd> telefon · <kbd>E</kbd> kulak · <kbd>V</kbd> ses
      </footer>

      {/* Last, so a flash or a tear reads as being on the glass rather than
          underneath the chrome. It is pointer-events: none and unmounts the
          instant it finishes. */}
      <Effects />

      {/* Above even the effects: the reticle shows where a press will land, and
          a press that lands under a flourish is a press you cannot aim. */}
      <Pointer />
      {(gestures || looking) && (
        <div className="hands-live">
          {looking ? `BAKIYOR — ${looking.toLocaleUpperCase('tr')}` : 'KAMERA AÇIK · KAPATMAK İÇİN G'}
        </div>
      )}
      <GestureGuide live={gestures} />
    </div>
  )
}
