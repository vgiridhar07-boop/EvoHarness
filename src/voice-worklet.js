/* EvoHarness Real-Time Voice AudioWorklet Processor
 * Downsamples arbitrary microphone sample rate (e.g. 44.1/48 kHz) to 16 kHz
 * mono 16-bit signed linear PCM (Int16Array) and emits 20-40ms frames
 * (default 480 samples = 30ms at 16 kHz) over MessagePort.
 */

const TARGET_SAMPLE_RATE = 16000;
const DEFAULT_FRAME_SAMPLES = 480; // 30ms @ 16kHz (within 320-640 range)

class Pcm16DownsamplerProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = Number(opts.targetSampleRate) || TARGET_SAMPLE_RATE;
    this.frameSamples = Math.max(
      320,
      Math.min(640, Number(opts.frameSamples) || DEFAULT_FRAME_SAMPLES)
    );
    this.ratio = sampleRate / this.targetRate;
    this.muted = false;

    // Fractional accumulator for anti-aliased box-filter downsampling
    this.phase = 0;
    this.bucketSum = 0;
    this.bucketCount = 0;

    // Output frame ring buffer (Int16)
    this.frameBuf = new Int16Array(this.frameSamples);
    this.frameIdx = 0;

    // Energy / ZCR metrics per emitted frame for client-side VAD
    this.sumSq = 0;
    this.zeroCrossings = 0;
    this.prevSample = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'setMuted') {
        this.muted = Boolean(msg.muted);
        if (this.muted) {
          this._resetBuffers();
        }
      } else if (msg.type === 'flush') {
        if (this.frameIdx > 0 && !this.muted) {
          this._emitFrame(this.frameIdx);
        }
        this._resetBuffers();
      }
    };
  }

  _resetBuffers() {
    this.phase = 0;
    this.bucketSum = 0;
    this.bucketCount = 0;
    this.frameIdx = 0;
    this.sumSq = 0;
    this.zeroCrossings = 0;
    this.prevSample = 0;
  }

  _emitFrame(length) {
    const out =
      length === this.frameSamples
        ? this.frameBuf.slice(0)
        : this.frameBuf.slice(0, length);
    const count = Math.max(1, length);
    const rms = Math.sqrt(this.sumSq / count);
    const zcr = this.zeroCrossings / count;
    const buffer = out.buffer;

    this.port.postMessage(
      {
        type: 'pcm',
        buffer,
        samples: length,
        sampleRate: this.targetRate,
        rms,
        zcr,
      },
      [buffer]
    );

    this.frameIdx = 0;
    this.sumSq = 0;
    this.zeroCrossings = 0;
  }

  _pushDownsampled(f32) {
    let clamped = f32;
    if (clamped > 1) clamped = 1;
    else if (clamped < -1) clamped = -1;

    this.sumSq += clamped * clamped;
    if ((clamped >= 0 && this.prevSample < 0) || (clamped < 0 && this.prevSample >= 0)) {
      this.zeroCrossings += 1;
    }
    this.prevSample = clamped;

    const s16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    this.frameBuf[this.frameIdx++] = s16;

    if (this.frameIdx >= this.frameSamples) {
      this._emitFrame(this.frameSamples);
    }
  }

  process(inputs) {
    if (this.muted) return true;
    const input = inputs && inputs[0];
    if (!input || !input.length) return true;

    const ch0 = input[0];
    if (!ch0 || !ch0.length) return true;
    const chCount = input.length;

    // Fast path if input is already at target sample rate
    if (Math.abs(this.ratio - 1) < 0.001) {
      for (let i = 0; i < ch0.length; i += 1) {
        let sample = ch0[i];
        if (chCount > 1) {
          for (let c = 1; c < chCount; c += 1) sample += input[c][i];
          sample /= chCount;
        }
        this._pushDownsampled(sample);
      }
      return true;
    }

    // Box-filter averaging downsampler (low overhead, anti-aliased enough for speech)
    for (let i = 0; i < ch0.length; i += 1) {
      let sample = ch0[i];
      if (chCount > 1) {
        for (let c = 1; c < chCount; c += 1) sample += input[c][i];
        sample /= chCount;
      }

      this.bucketSum += sample;
      this.bucketCount += 1;
      this.phase += 1;

      if (this.phase >= this.ratio) {
        this._pushDownsampled(this.bucketSum / this.bucketCount);
        this.phase -= this.ratio;
        this.bucketSum = 0;
        this.bucketCount = 0;
      }
    }

    return true;
  }
}

registerProcessor('pcm16-downsampler', Pcm16DownsamplerProcessor);
