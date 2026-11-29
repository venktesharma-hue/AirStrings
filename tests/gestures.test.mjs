import test from "node:test";
import assert from "node:assert/strict";
import { HandHistory, prepareDisplayPose, projectPoint } from "../src/handTracker.js";
import { StringEngine, intersection } from "../src/stringEngine.js";
import { noteName, pitchForLength } from "../src/audioEngine.js";

const p = (x, y) => ({ x, y });
const hand = (id, x, y, pinched = true, fingers = []) => ({ id, pinch: p(x, y), pinched, fingers });
function setup() {
  const notes = [], tuning = [], damping = [];
  const audio = { pluck: (...args) => notes.push(args), tune: (...args) => tuning.push(args), damp: id => damping.push(id) };
  const engine = new StringEngine(audio);
  engine.resize(1000, 600);
  return { engine, notes, tuning, damping };
}

test("mirroring includes the centered video cover crop", () => {
  const view = { width: 480, height: 480, videoWidth: 640, videoHeight: 480 };
  assert.deepEqual(projectPoint(p(0.5, 0.5), view), p(240, 240));
  assert.deepEqual(projectPoint(p(0.125, 0.25), view), p(480, 120));
  assert.deepEqual(projectPoint(p(0.875, 0.75), view), p(0, 360));
});

const fullView = { width: 1000, height: 1000, videoWidth: 1000, videoHeight: 1000 };
function detection(x, label, ratio) {
  const points = Array.from({ length: 21 }, () => p(x, 0.5));
  points[0] = p(x, 0.64); points[9] = p(x, 0.37);
  points[5] = p(x - 0.05, 0.39); points[17] = p(x + 0.07, 0.42);
  points[8] = p(x - 0.06, 0.18); points[4] = p(points[8].x + ratio * 0.27, points[8].y);
  for (const tip of [12, 16, 20]) {
    points[tip - 2] = p(x + tip * 0.003, 0.33);
    points[tip] = p(x + tip * 0.004, 0.22);
  }
  return { label, points };
}

test("pinch thresholds have hysteresis, including after release", () => {
  const history = new HandHistory();
  const ratios = [0.24, 0.43, 0.70, 0.43, 0.24];
  const actual = ratios.map((r, i) => history.read([detection(0.4, "Left", r)], i * 100, fullView)[0].pinched);
  assert.deepEqual(actual, [true, true, false, false, true]);
});

test("order swaps keep slot identities, a missed frame breaks fingertip sweeps", () => {
  const h = new HandHistory();
  const a = detection(0.18, "Left", 0.85), b = detection(0.76, "Right", 0.8);
  const [first, second] = h.read([a, b], 0, fullView);
  assert.deepEqual(h.read([b, a], 32, fullView).map(k => k.id), [second.id, first.id]);
  h.read([b], 64, fullView);
  const [back] = h.read([a, b], 90, fullView);
  assert.equal(back.id, first.id);
  assert.deepEqual(back.fingers.map(f => f.tip), [8, 12, 16, 20]);
  assert.ok(back.fingers.every(f => f.previous === null));
  assert.ok(h.read([a], 430, fullView)[0].fingers.every(f => !f.previous));
});

test("fast motion follows the new frame and bounded visual prediction never moves a measured tip", () => {
  const history = new HandHistory();
  history.read([detection(0.2, "Left", 0.8)], 10, fullView);
  const [h] = history.read([detection(0.3, "Left", 0.8)], 43, fullView);
  const measured = { ...h.landmarks[8] };
  const target = projectPoint(detection(0.3, "Left", 0.8).points[8], fullView);
  assert.ok(Math.abs(measured.x - target.x) < 1);
  prepareDisplayPose(h, 143);
  assert.ok(h.visual[8].x < measured.x && measured.x - h.visual[8].x <= 30);
  assert.deepEqual(h.landmarks[8], measured);
  assert.equal(h.fingers[0].current.x, measured.x);
});

test("first release locks the last good pinch and the current held point exactly once", () => {
  const { engine } = setup();
  engine.handleHands([hand(0, 120, 110), hand(1, 530, 250)], 0);
  engine.handleHands([hand(0, 100, 130), hand(1, 660, 240)], 33);
  engine.handleHands([hand(0, 160, 105, false), hand(1, 690, 250)], 66);
  assert.equal(engine.strings.length, 1);
  assert.deepEqual(engine.strings[0].a, p(100, 130)); assert.deepEqual(engine.strings[0].b, p(690, 250));
  engine.handleHands([hand(0, 180, 100, false), hand(1, 705, 250)], 99);
  assert.equal(engine.preview, null); assert.equal(engine.grabs.size, 0);
  assert.deepEqual(engine.strings[0].b, p(690, 250));
});

test("simultaneous release commits once, tracking loss and undersized drafts cancel", () => {
  const { engine } = setup();
  engine.handleHands([hand(0, 100, 200), hand(1, 500, 200)], 0);
  engine.handleHands([hand(0, 130, 190, false), hand(1, 490, 230, false)], 32);
  assert.equal(engine.strings.length, 1);
  engine.handleHands([hand(0, 300, 380), hand(1, 315, 390)], 65);
  engine.handleHands([hand(0, 300, 380, false), hand(1, 315, 390, false)], 98);
  assert.equal(engine.strings.length, 1);
  engine.handleHands([hand(0, 220, 380), hand(1, 720, 400)], 130);
  engine.handleHands([hand(0, 220, 380)], 162);
  assert.equal(engine.preview, null); assert.equal(engine.strings.length, 1);
});

test("clearing a draft consumes the held pinches until release", () => {
  const { engine } = setup();
  const pinches = [hand(0, 120, 110), hand(1, 530, 250)];
  engine.handleHands(pinches, 0); engine.remove(true); engine.handleHands(pinches, 33);
  assert.equal(engine.preview, null);
  engine.handleHands(pinches.map(h => ({ ...h, pinched: false })), 66);
  engine.handleHands(pinches, 99); assert.ok(engine.preview);
});

test("a held endpoint retunes the same string the other hand crosses", () => {
  const { engine, notes, tuning } = setup();
  const s = engine.add(p(100, 300), p(700, 300)), original = s.hz;
  engine.handleHands([hand(0, 99, 300), hand(1, 850, 100)], 0);
  assert.equal(engine.grabs.size, 1); assert.equal(engine.preview, null);
  const crossing = { tip: 8, previous: p(560, 260), current: p(560, 340), dt: 32 };
  engine.handleHands([hand(0, 400, 300), hand(1, 560, 340, false, [crossing])], 33);
  assert.equal(engine.strings.length, 1); assert.ok(s.hz > original * 1.99);
  assert.deepEqual(tuning.at(-1), [s.id, s.hz]); assert.equal(notes[0][1], s.hz);
  assert.equal(engine.particles[0].x, 560); assert.equal(engine.particles[0].y, 300);
});

test("swept segments catch every crossed string with independent finger and string cooldowns", () => {
  const { engine, notes } = setup();
  for (const y of [100, 180, 260]) engine.add(p(120, y), p(720, y));
  const top = p(300, 50), bottom = p(300, 320);
  engine.sweep(8, top, bottom, 20, 100);
  assert.equal(notes.length, 3);
  engine.sweep(8, bottom, top, 20, 180); assert.equal(notes.length, 3);
  for (const finger of [12, 16, 20]) engine.sweep(finger, bottom, top, 20, 180);
  assert.equal(notes.length, 12);
  engine.sweep(8, top, bottom, 20, 221); assert.equal(notes.length, 15);
  assert.equal(engine.particles.length, 15 * 30);
  engine.sweep(8, p(300,180.3), p(300,179.8), 16, 450); assert.equal(notes.length, 15);
});

test("parallel, degenerate and leaving-contact segments do not pluck", () => {
  const a = p(0, 0), b = p(80, 0);
  assert.equal(intersection(p(1,0), p(70,0), a, b), null);
  assert.equal(intersection(p(40,0), p(40,25), a, b), null);
  assert.equal(intersection(p(40,-1), p(40,1), a, a), null);
  assert.equal(intersection(p(90,-1), p(90,1), a, b), null);
  assert.deepEqual(intersection(p(40,-1), p(40,1), a, b), { x:40, y:0, u:0.5, t:0.5 });
});

test("length maps inversely within range and quantization stays in C major pentatonic", () => {
  assert.equal(pitchForLength(0, 1000), 1100); assert.equal(pitchForLength(2000, 1000), 75);
  assert.equal(pitchForLength(200, 1000), 2 * pitchForLength(400, 1000));
  for (let length = 1; length < 1200; length += 11) {
    const hz = pitchForLength(length, 1000, "pentatonic");
    assert.ok(hz >= 75 && hz <= 1100); assert.match(noteName(hz), /^[CDEGA]\d$/);
  }
});

test("a uniform resize preserves pitch and relative endpoints and cancels active input", () => {
  const { engine, damping } = setup();
  const s = engine.add(p(120, 100), p(700, 320)), hz = s.hz;
  const t = engine.add(p(50, 300), p(900, 400));
  engine.handleHands([hand(0, 120, 100)], 0);
  engine.resize(500, 300);
  assert.deepEqual(s.a, p(60,50)); assert.deepEqual(s.b, p(350,160)); assert.equal(s.hz, hz);
  assert.equal(engine.grabs.size, 0);
  engine.remove(); assert.deepEqual(engine.strings, [s]); assert.deepEqual(damping, [t.id]);
});
