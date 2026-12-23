import { lazy, Suspense, useCallback } from 'react'
import { useStore } from '../store'
import { UltronScene } from './ultron/UltronScene'

/** Cador'un ilk reaktörü. Yalnızca seçilirse ya da WebGL2 yoksa yüklenir. */
const Classic = lazy(() => import('./Scene').then((m) => ({ default: m.Scene })))

export function Stage() {
  const look = useStore((s) => s.look)
  const setLook = useStore((s) => s.setLook)
  const fallback = useCallback(() => setLook('klasik'), [setLook])
  return look === 'klasik' ? (
    <Suspense fallback={null}>
      <Classic />
    </Suspense>
  ) : (
    <UltronScene onUnsupported={fallback} />
  )
}
