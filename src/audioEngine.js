const LOW_HZ = 75;
const HIGH_HZ = 1100;
const pitchClasses = [0, 2, 4, 7, 9];
const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const midiFrequency = note => 440 * 2 ** ((note - 69) / 12);
const scale = Array.from({ length: 128 }, (_, midi) => midi)
  .filter(midi => pitchClasses.includes(midi % 12)).map(midiFrequency)
  .filter(frequency => frequency >= LOW_HZ && frequency <= HIGH_HZ);

export function pitchForLength(length, viewportDiagonal, mode = "continuous") {
  // The virtual tension scales with the viewport. A uniform resize preserves tuning.
  const hz = Math.min(HIGH_HZ, Math.max(LOW_HZ, LOW_HZ * viewportDiagonal * 0.86 / Math.max(1, length)));
  if (mode === "continuous") return hz;
  return scale.reduce((best, next) =>
    Math.abs(Math.log2(next / hz)) < Math.abs(Math.log2(best / hz)) ? next : best);
}

export function noteName(hz) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return noteNames[midi % 12] + (Math.floor(midi / 12) - 1);
}

function roomImpulse(ctx) {
  const length = Math.round(ctx.sampleRate * 1.15);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const samples = impulse.getChannelData(channel);
    let diffuse = 0;
    for (let i = Math.round((0.012 + channel * 0.003) * ctx.sampleRate); i < length; i++) {
      diffuse = diffuse * 0.54 + (Math.random() * 2 - 1) * 0.46;
      samples[i] = diffuse * (1 - i / length) ** 3.3;
    }
  }
  return impulse;
}

export class AudioEngine {
  constructor(onStateChange = () => {}) {
    this.onStateChange = onStateChange;
    this.context = null;
    this.ready = null;
    this.node = null;
    this.analyser = null;
  }

  // Called directly from the activation gesture, before camera/model promises.
  unlock() {
    if (!this.context || this.context.state === "closed") {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return Promise.reject(new Error("Web Audio is unavailable in this browser."));
      try {
        this.context = new Context({ latencyHint: "interactive" });
      } catch (error) { return Promise.reject(error); }
      const ctx = this.context;
      ctx.onstatechange = () => this.onStateChange(ctx.state);
      const resumed = ctx.resume();
      this.ready = Promise.all([resumed, this.buildGraph(ctx)]).then(() => undefined);
      return this.ready;
    }
    return Promise.all([this.context.resume(), this.ready]);
  }

  async buildGraph(ctx) {
    if (!ctx.audioWorklet) throw new Error("Audio needs HTTPS or a localhost address in this browser.");
    await ctx.audioWorklet.addModule(new URL("./pluckProcessor.js", import.meta.url));
    if (this.context !== ctx || ctx.state === "closed") return;
    const instrument = new AudioWorkletNode(ctx, "airstrings-pluck", {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2]
    });
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 9;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.16;
    const reverb = ctx.createConvolver();
    reverb.buffer = roomImpulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.115;
    instrument.connect(compressor);
    instrument.connect(reverb).connect(wet).connect(compressor);

    // A bounded transfer curve after the entire wet/dry mix also catches the
    // attack interval of the compressor, including simultaneous full-force strums.
    const limiter = ctx.createWaveShaper();
    limiter.curve = Float32Array.from({ length: 4097 }, (_, i) => 0.92 * Math.tanh(1.38 * (i / 2048 - 1)));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    compressor.connect(limiter).connect(analyser).connect(ctx.destination);
    this.node = instrument;
    this.analyser = analyser;
  }

  pluck(id, frequency, velocity, position, pan) {
    this.node?.port.postMessage({ type: "pluck", id, frequency, velocity, position, pan });
  }

  tune(id, frequency) { this.node?.port.postMessage({ type: "tune", id, frequency }); }
  damp(id) { this.node?.port.postMessage({ type: "damp", id }); }
  close() {
    const ctx = this.context;
    this.context = this.ready = this.node = this.analyser = null;
    if (ctx) {
      ctx.onstatechange = null;
      if (ctx.state !== "closed") ctx.close().catch(() => {});
    }
  }
}
