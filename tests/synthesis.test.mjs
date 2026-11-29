import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../src/pluckProcessor.js", import.meta.url), "utf8");
const sampleRate = 48000;
function instrument() {
  let Processor, seed = 214748;
  const math = Object.create(Math);
  math.random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  runInNewContext(source, { sampleRate, Math: math, Float32Array,
    AudioWorkletProcessor: class { constructor() { this.port = {}; } },
    registerProcessor: (_, processor) => { Processor = processor; } });
  return new Processor();
}
function send(synth, type, fields) { synth.port.onmessage({ data: { type, id: 1, ...fields } }); }
function render(synth, seconds) {
  const out = new Float32Array(Math.ceil(sampleRate * seconds));
  for (let i = 0; i < out.length; i += 128) {
    const left = out.subarray(i, Math.min(i + 128, out.length));
    synth.process([], [[left, new Float32Array(left.length)]]);
  }
  return out;
}
const rms = a => Math.sqrt(a.reduce((n, s) => n + s * s, 0) / a.length);
function localFundamental(samples, target) {
  // Locate the strongest nearby period using normalized autocorrelation.
  let best = -1, period = 0;
  for (let lag = Math.floor(sampleRate / target * 0.88); lag <= Math.ceil(sampleRate / target * 1.12); lag++) {
    let dot = 0, aa = 0, bb = 0;
    for (let i = 0; i < samples.length - lag; i++) {
      const a = samples[i], b = samples[i + lag];
      dot += a * b; aa += a * a; bb += b * b;
    }
    const score = dot / Math.sqrt(aa * bb);
    if (score > best) { best = score; period = lag; }
  }
  assert.ok(best > 0.96, "The delay line should produce a periodic tone.");
  return sampleRate / period;
}

test("the ringing delay line changes pitch during a drag and decays naturally", () => {
  const synth = instrument();
  send(synth, "pluck", { frequency: 220, velocity: 0.9, position: 0.41, pan: 0.5 });
  const first = render(synth, 0.23);
  assert.ok(Math.abs(localFundamental(first.subarray(4800), 220) - 220) < 2);
  send(synth, "tune", { frequency: 440 });
  const bent = render(synth, 0.38);
  assert.ok(Math.abs(localFundamental(bent.subarray(11520), 440) - 440) < 4);
  assert.ok(rms(bent.subarray(12000)) < rms(first.subarray(600, 4000)));
  render(synth, 5); assert.equal(synth.voices.length, 0);
});

test("hard plucks produce a louder, brighter attack; note removal damps the tail", () => {
  function attack(velocity) {
    const synth = instrument();
    send(synth, "pluck", { frequency: 330, velocity, position: 0.36, pan: 0.5 });
    const a = render(synth, 0.045);
    const differences = a.slice(1).map((v, i) => v - a[i]);
    send(synth, "damp", {}); render(synth, 0.015); assert.equal(synth.voices.length, 0);
    return { level: rms(a), highFrequency: rms(differences) / rms(a) };
  }
  const soft = attack(0.08), hard = attack(0.94);
  assert.ok(hard.level > soft.level * 2);
  assert.ok(hard.highFrequency > soft.highFrequency);
});
