// A fractional delay line per note. The audio rendering thread is independent
// of camera inference, paint timing, and the number of suspended strings.
class PluckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = [];
    this.glide = 1 - Math.exp(-1 / (sampleRate * 0.014));
    this.port.onmessage = ({ data }) => {
      if (data.type === "pluck") this.excite(data);
      else for (const voice of this.voices) {
        if (voice.id !== data.id) continue;
        if (data.type === "tune") this.setPitch(voice, data.frequency);
        if (data.type === "damp") voice.fade = Math.min(voice.fade, Math.ceil(sampleRate * 0.009));
      }
    };
  }

  setPitch(voice, frequency) {
    frequency = Math.max(75, Math.min(1100, frequency));
    // The two-tap low-pass filter contributes a fractional sample of delay.
    voice.target = sampleRate / frequency - voice.tone;
    voice.feedback = Math.pow(0.001, 1 / (frequency * voice.decay));
  }

  excite({ id, frequency, velocity, position, pan }) {
    const v = Math.max(0, Math.min(1, velocity));
    const decay = 2.1 + 2.3 * v;
    const line = new Float32Array(Math.ceil(sampleRate / 75) + 4);
    const period = Math.round(sampleRate / frequency);
    const noise = new Float32Array(period);
    const brightness = 0.24 + v * 0.72;
    let last = 0, mean = 0;
    for (let i = 0; i < period; i++) {
      last += brightness * ((Math.random() * 2 - 1) - last);
      noise[i] = last;
      mean += last;
    }
    mean /= period;
    const pick = Math.max(1, Math.round(period * Math.max(0.05, Math.min(0.95, position))));
    // Seed one period of noise, comb-shaped by pick position. Tile its history
    // so a rapid increase in delay can read a continuous previously excited line.
    for (let i = 0; i < line.length; i++) {
      const k = (period + (i - line.length) % period) % period;
      line[i] = (noise[k] - mean) - 0.55 * (noise[(k + pick) % period] - mean);
    }
    const angle = Math.max(0, Math.min(1, pan)) * Math.PI / 2;
    const gain = 0.14 + 0.36 * v;
    const voice = { id, line, head: 0, previous: 0, delay: 0, target: 0, feedback: 0,
      tone: 0.48 - 0.19 * v, decay, left: gain * Math.cos(angle), right: gain * Math.sin(angle),
      remaining: Math.ceil((decay + 0.15) * sampleRate), fade: Infinity, age: 0 };
    this.setPitch(voice, frequency);
    voice.delay = voice.target;
    // Bound only sounding tails. Prefer the closest-to-finished note under load.
    if (this.voices.length >= 96) {
      let quietest = 0;
      for (let i = 1; i < this.voices.length; i++)
        if (this.voices[i].remaining < this.voices[quietest].remaining) quietest = i;
      this.voices.splice(quietest, 1);
    }
    this.voices.push(voice);
  }

  process(_inputs, outputs) {
    const [left, right] = outputs[0];
    if (!left || !right) return true;
    const release = Math.ceil(sampleRate * 0.009);
    const attack = Math.ceil(sampleRate * 0.0015);
    for (let n = this.voices.length - 1; n >= 0; n--) {
      const v = this.voices[n];
      const buffer = v.line, size = buffer.length;
      const end = Math.min(left.length, v.remaining, v.fade);
      for (let i = 0; i < end; i++) {
        v.delay += (v.target - v.delay) * this.glide;
        let read = v.head - v.delay;
        if (read < 0) read += size;
        const a = Math.floor(read), b = a + 1 === size ? 0 : a + 1;
        const sample = buffer[a] + (buffer[b] - buffer[a]) * (read - a);
        buffer[v.head] = v.feedback * (sample + (v.previous - sample) * v.tone);
        v.previous = sample;
        if (++v.head === size) v.head = 0;
        const envelope = Math.min(1, ++v.age / attack, v.fade / release, v.remaining / release);
        left[i] += sample * v.left * envelope;
        right[i] += sample * v.right * envelope;
        v.remaining--;
        v.fade--;
      }
      if (v.remaining <= 0 || v.fade <= 0) this.voices.splice(n, 1);
    }
    return true;
  }
}

registerProcessor("airstrings-pluck", PluckProcessor);
