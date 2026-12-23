/**
 * Bellekteki int8 vektör deposu ve gömme (embedding) çağrısı.
 * 150 bin vektör yaklaşık 150 MB tutar; tam tarama 200 ms'nin altındadır.
 */
export const DIM = 1024
const MODEL = 'bge-m3'

export function vectorStore() {
  let ids = new Float64Array(0)
  let mat = new Int8Array(0)
  let count = 0
  return {
    get size() {
      return count
    },
    clear() {
      count = 0
    },
    push(id, vec) {
      if ((count + 1) * DIM > mat.length) {
        const cap = Math.max(1024, Math.ceil(count * 1.5))
        const m = new Int8Array(cap * DIM)
        m.set(mat)
        mat = m
        const n = new Float64Array(cap)
        n.set(ids)
        ids = n
      }
      ids[count] = id
      mat.set(vec, count * DIM)
      count++
    },
    nearest(vec, k) {
      const top = []
      for (let i = 0; i < count; i++) {
        let s = 0
        const o = i * DIM
        for (let j = 0; j < DIM; j++) s += mat[o + j] * vec[j]
        if (top.length < k || s > top[top.length - 1][0]) {
          let at = top.findIndex((t) => s > t[0])
          if (at === -1) at = top.length
          top.splice(at, 0, [s, ids[i]])
          if (top.length > k) top.pop()
        }
      }
      return top.map((t) => t[1])
    },
  }
}

export const embedder = (api) => async (input, timeout) => {
  const res = await fetch(`${api}/api/embed`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeout),
    body: JSON.stringify({ model: MODEL, input, truncate: true, keep_alive: '10m' }),
  })
  if (!res.ok) throw new Error(`embed ${res.status}: ${(await res.text()).slice(0, 160)}`)
  return (await res.json()).embeddings.map((v) => {
    let n = 0
    for (const x of v) n += x * x
    n = Math.sqrt(n) || 1
    return Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round((x / n) * 400))))
  })
}
