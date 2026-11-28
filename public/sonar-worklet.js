// Plays the chirp on repeat and hands back microphone frames aligned to it.
class SonarProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.tx = options.processorOptions.tx
    this.n = this.tx.length
    this.gain = options.processorOptions.gain
    this.target = this.gain
    this.i = 0
    this.frame = new Float32Array(this.n)
    this.port.onmessage = (e) => {
      if (typeof e.data?.gain === 'number') this.target = Math.max(0, Math.min(1, e.data.gain))
    }
  }

  process(inputs, outputs) {
    const out = outputs[0]
    const mic = inputs[0] && inputs[0][0]
    const len = out[0].length
    for (let j = 0; j < len; j++) {
      this.gain += (this.target - this.gain) * 0.001 // glide, no clicks
      const v = this.tx[this.i] * this.gain
      for (let c = 0; c < out.length; c++) out[c][j] = v
      this.frame[this.i] = mic ? mic[j] : 0
      if (++this.i === this.n) {
        this.port.postMessage(this.frame, [this.frame.buffer])
        this.frame = new Float32Array(this.n)
        this.i = 0
      }
    }
    return true
  }
}
registerProcessor('sonar', SonarProcessor)
