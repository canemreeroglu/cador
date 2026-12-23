/**
 * Canlı göstergeler: işlemci, bellek, disk ve Cador'un kendi parçalarının sağlığı.
 *
 * Ajan raporu bunları saatte birkaç kez yazar; ekrandaki gösterge ise o anı
 * göstermeli. Hepsi Node'un kendi ölçümleri, ayrı bir süreç başlatmaz.
 */
import os from 'node:os'
import { statfsSync } from 'node:fs'

const totals = () =>
  os.cpus().reduce(
    (sum, { times }) => {
      const all = Object.values(times).reduce((a, b) => a + b, 0)
      return { idle: sum.idle + times.idle, all: sum.all + all }
    },
    { idle: 0, all: 0 },
  )

/** İki sayaç okuması arasındaki işlemci kullanımı, yüzde. */
export function cpuPercent(before, after) {
  const all = after.all - before.all
  if (all <= 0) return null
  return Math.max(0, Math.min(100, Math.round(100 * (1 - (after.idle - before.idle) / all))))
}

/** Genel sağlık: ortalama, ama en kötü parça puanı aşağı çeker. */
export function healthScore(items) {
  const known = items.map((i) => i.score).filter((n) => Number.isFinite(n))
  if (!known.length) return null
  const mean = known.reduce((a, b) => a + b, 0) / known.length
  return Math.round(mean * 0.7 + Math.min(...known) * 0.3)
}

function diskUsage(drive) {
  try {
    const s = statfsSync(`${drive}:\\`)
    return s.blocks ? { name: drive, used: Math.round(100 * (1 - s.bavail / s.blocks)) } : null
  } catch {
    return null
  }
}

export function createLive() {
  let before = totals()
  let cpu = null
  let at = Date.now()
  return ({ online, ears, brain, voiceLocked }) => {
    // İki pencere birden sorarsa aralık çok kısalıp ölçü zıplamasın.
    if (Date.now() - at > 900) {
      const after = totals()
      cpu = cpuPercent(before, after) ?? cpu
      before = after
      at = Date.now()
    }
    const ramTotal = os.totalmem()
    const ramUsed = ramTotal - os.freemem()
    const ram = Math.round((100 * ramUsed) / ramTotal)
    const disks = ['C', 'D'].map(diskUsage).filter(Boolean)
    const items = [
      { name: 'İşlemci payı', score: cpu == null ? null : 100 - cpu },
      { name: 'Boş bellek', score: 100 - ram },
      ...disks.map((d) => ({ name: `Boş disk ${d.name}`, score: 100 - d.used })),
      { name: 'İnternet', score: online ? 100 : 0, text: online ? 'var' : 'yok' },
      { name: 'Yerel kulak', score: ears ? 100 : 0, text: ears ? 'kurulu' : 'yok' },
      { name: 'Yerel beyin', score: brain ? 100 : 0, text: brain ? 'kurulu' : 'yok' },
      { name: 'Ses kilidi', score: voiceLocked ? 100 : 0, text: voiceLocked ? 'açık' : 'kapalı' },
    ]
    return {
      cpu,
      ram,
      ramUsed: +(ramUsed / 2 ** 30).toFixed(1),
      ramTotal: +(ramTotal / 2 ** 30).toFixed(1),
      disks,
      uptime: Math.round(process.uptime()),
      health: { score: healthScore(items.filter((i) => i.name !== 'Ses kilidi')), items },
    }
  }
}
