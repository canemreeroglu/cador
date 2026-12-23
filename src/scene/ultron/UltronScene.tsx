import { useEffect, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Orbits } from '../Orbits'
import { useStore, accentFor, type Phase } from '../../store'
import { NeuralOrb } from './neuralOrb'
import { OrbParams, resolveOrbState, type OrbState } from './orbStates'

/**
 * Open Ultron'un iki görünümü: sinir küresi ve insansı hologram.
 *
 * Küre bu sayfada WebGL2 ile çizilir; hologram ağır olduğu için ayrı bir
 * çerçevede (sentinel.html) ve yalnızca seçiliyken yaşar.
 */

const hudPhase = (p: Phase) =>
  p === 'speaking' ? 'speaking'
  : p === 'thinking' || p === 'tooling' ? 'thinking'
  : p === 'listening' || p === 'waking' ? 'listening'
  : 'idle'

function Rings() {
  const dash = (r: number, w: number, d: string, o = 1) => <circle cx="200" cy="200" r={r} strokeWidth={w} strokeDasharray={d} opacity={o} />
  return (
    <svg viewBox="0 0 400 400" className="u-rings" aria-hidden="true">
      <g className="u-r1">{dash(192, 9, '1.4 5.3', 0.55)}</g>
      <g className="u-r1">{dash(192, 16, '2.5 98')}</g>
      <g className="u-r2">{dash(172, 2.5, '290 70')}</g>
      <g className="u-r3">{dash(156, 7, '38 13', 0.3)}</g>
      <g className="u-r4">{dash(140, 1.5, '210 230')}</g>
      <g className="u-r5">{dash(124, 3, '60 120', 0.8)}</g>
      <circle cx="200" cy="200" r="112" strokeWidth="1" opacity=".5" />
      <g className="u-spin">{dash(132, 4, '90 740')}</g>
    </svg>
  )
}

function Orb({ onUnsupported }: { onUnsupported: () => void }) {
  const holder = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Tuval burada yaratılır: bırakılan bir WebGL bağlamı aynı tuvalde dirilmez.
    const canvas = document.createElement('canvas')
    canvas.className = 'u-canvas'
    holder.current!.append(canvas)
    const orb = NeuralOrb.create(canvas)
    if (!orb) {
      canvas.remove()
      onUnsupported()
      return
    }
    const params = new OrbParams()
    let raf = 0
    let last = 0
    let level = 0
    let state: OrbState = 'idle'
    let since = 0
    let before: Phase = 'offline'
    let workFrom = 0
    let failed: string | null = null
    const at = { wake: -Infinity, done: -Infinity, error: -Infinity }

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      const s = useStore.getState()
      if (s.phase !== before) {
        if (s.phase === 'waking') at.wake = t
        if (before === 'speaking' && s.phase === 'listening') at.done = t
        if (s.phase === 'thinking') workFrom = t
        before = s.phase
      }
      if (s.error !== failed) {
        if (s.error) at.error = t
        failed = s.error
      }
      const phase = hudPhase(s.phase)
      level += (Math.min(1, s.level) - level) * 0.3
      const next = resolveOrbState({
        phase,
        // Ne kadar uzun düşünürse o kadar yoğunlaşır.
        effort: t - workFrom > 6000 ? 'hard' : t - workFrom > 1500 ? 'normal' : 'easy',
        tools: s.phase === 'tooling' ? 1 : 0,
        wakeAt: at.wake, doneAt: at.done, errorAt: at.error, now: t,
      })
      if (next !== state) {
        state = next
        since = t
      }
      const dt = last ? Math.min(0.1, (t - last) / 1000) : 0
      last = t
      const px = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 2))
      if (!px || orb.contextLost) return
      if (canvas.width !== px) canvas.width = canvas.height = px
      const r = s.ui.reactor
      holder.current!.style.transform = `scale(${r.scale})`
      holder.current!.style.opacity = r.visible ? String(Math.min(1, r.intensity) * (s.phase === 'offline' ? 0.55 : 1)) : '0'
      orb.render({
        t: t / 1000, dt, params: params.step(state, dt), stateAge: (t - since) / 1000,
        amp: phase === 'speaking' ? level : 0,
        listen: phase === 'listening' ? level : 0,
        sinceWake: (t - at.wake) / 1000, sinceDone: (t - at.done) / 1000,
        accent: HEX.test(r.color ?? '') ? r.color! : HEX.test(accentFor(s.phase, s.ui)) ? accentFor(s.phase, s.ui) : RED,
      })
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      orb.dispose()
      canvas.remove()
    }
  }, [onUnsupported])

  const phase = useStore((s) => s.phase)
  const accent = useStore((s) => accentFor(s.phase, s.ui))
  return (
    <div className={`u-core u-${hudPhase(phase)}`} style={{ ['--accent' as string]: accent }}>
      <Rings />
      <div ref={holder} className="u-orb" />
    </div>
  )
}

const HEX = /^#[0-9a-f]{6}$/i
const RED = '#ff2a1f'

function Hologram() {
  const frame = useRef<HTMLIFrameElement>(null)
  const alarm = useStore((s) => s.ui.accent)
  useEffect(() => {
    // Saniyede 30 kez yeter: çerçeve seviyeyi kendisi yumuşatıyor.
    const id = setInterval(() => {
      const { phase, level } = useStore.getState()
      frame.current?.contentWindow?.postMessage({ state: hudPhase(phase), level }, location.origin)
    }, 33)
    return () => clearInterval(id)
  }, [])
  return (
    <iframe
      ref={frame}
      className="u-hologram"
      src="/sentinel.html"
      title="Hologram"
      tabIndex={-1}
      // Kırmızı burada olağan renk; acil durumda sahne kehribara döner.
      style={alarm ? { filter: 'hue-rotate(38deg) saturate(1.2)' } : undefined}
    />
  )
}

export function UltronScene({ onUnsupported }: { onUnsupported: () => void }) {
  const look = useStore((s) => s.look)
  const orbiting = useStore((s) => s.ui.orbits.length > 0)
  const [lost, setLost] = useState(false)
  useEffect(() => {
    if (lost) onUnsupported()
  }, [lost, onUnsupported])
  const [fail] = useState(() => () => setLost(true))
  return (
    <div className="u-scene">
      <div className="u-grid" />
      {look === 'insan' ? <Hologram /> : <Orb onUnsupported={fail} />}
      {orbiting && (
        <Canvas className="scene" camera={{ position: [0, 0, 6.2], fov: 45 }} gl={{ alpha: true }} dpr={[1, 2]}>
          <Orbits />
        </Canvas>
      )}
    </div>
  )
}
