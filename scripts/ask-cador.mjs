// Cador'a sesi atlayarak yazılı soru sorar ve yanıt süresini ölçer.
// node scripts/ask-cador.mjs "soru 1" "soru 2"
import WebSocket from 'ws'

const ws = new WebSocket('ws://127.0.0.1:8787', { origin: 'http://localhost:5173' })
const questions = process.argv.slice(2)

ws.on('open', async () => {
  for (const [i, q] of questions.entries()) {
    const id = `t${i}`
    const t0 = Date.now()
    let first = 0
    const tools = []
    const done = new Promise((resolve) => {
      const onMsg = (raw) => {
        const m = JSON.parse(String(raw))
        if (m.ask !== id) return
        if (m.type === 'delta' && !first) first = Date.now() - t0
        if (m.type === 'tool') tools.push(m.name)
        if (m.type === 'done' || m.type === 'error') {
          ws.off('message', onMsg)
          resolve(m)
        }
      }
      ws.on('message', onMsg)
    })
    ws.send(JSON.stringify({ type: 'ask', id, text: q }))
    const m = await done
    console.log(`\nSORU: ${q}`)
    console.log(`ilk kelime: ${first ? first + ' ms' : '-'} | toplam: ${Date.now() - t0} ms | araçlar: ${tools.join(', ') || 'yok'}`)
    console.log(`YANIT: ${m.text ?? m.message ?? JSON.stringify(m)}`)
  }
  ws.close()
})
ws.on('error', (e) => {
  console.error('bağlanamadı:', e.message)
  process.exit(1)
})
