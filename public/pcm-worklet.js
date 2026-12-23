/* Mikrofonu 1024 örneklik parçalar hâlinde sayfaya aktarır (ses kilidi için). */
class PcmTap extends AudioWorkletProcessor {
  constructor(options) {
    super()
    // Her n örnekten biri alınır (48 kHz -> 16 kHz); süzgeç sayfada uygulanır.
    this.step = options?.processorOptions?.step ?? 1
    this.skip = 0
    this.buf = new Float32Array(1024)
    this.at = 0
  }
  process(inputs) {
    const ch = inputs[0]?.[0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      if (this.skip++ % this.step) continue
      this.buf[this.at++] = ch[i]
      if (this.at === this.buf.length) {
        this.port.postMessage(this.buf.slice())
        this.at = 0
      }
    }
    return true
  }
}
registerProcessor('pcm-tap', PcmTap)
