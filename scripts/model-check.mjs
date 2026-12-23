// Hangi modellerin bu hesapta çalıştığını ve ne kadar hızlı yanıt verdiğini ölçer.
// node scripts/model-check.mjs claude-sonnet-5-5 claude-haiku-5-5
import { query } from '@anthropic-ai/claude-agent-sdk'

for (const model of process.argv.slice(2)) {
  const t0 = Date.now()
  let first = 0
  let out = ''
  try {
    for await (const msg of query({
      prompt: 'Tek kelimeyle yanıtla: Türkiye\'nin başkenti?',
      options: {
        model,
        effort: 'low',
        tools: [],
        mcpServers: {},
        strictMcpConfig: true,
        settingSources: [],
        persistSession: false,
        includePartialMessages: true,
        maxTurns: 1,
      },
    })) {
      if (!first && msg.type === 'stream_event') first = Date.now() - t0
      if (msg.type === 'result') out = `${msg.subtype} ${JSON.stringify(msg.result ?? msg.errors ?? '')}`
    }
    console.log(`${model}: ilk token ${first} ms, toplam ${Date.now() - t0} ms -> ${out}`)
  } catch (err) {
    console.log(`${model}: HATA ${err.message}`)
  }
}
