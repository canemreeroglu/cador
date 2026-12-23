/**
 * transformers.js model kökü tek bir genel ayardır; ses kilidi ve çevrimdışı
 * konuşma tanıma farklı klasörlerden yüklenir. Yüklemeler burada sıraya girer
 * ki biri diğerinin kökünü değiştirmesin.
 */
let chain = Promise.resolve()

export function loadFrom(root, fn) {
  const job = chain.then(async () => {
    const tf = await import('@huggingface/transformers')
    tf.env.allowRemoteModels = false
    tf.env.localModelPath = root
    return fn(tf)
  })
  chain = job.catch(() => {})
  return job
}
