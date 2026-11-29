import { pitchForLength } from "./audioEngine.js";

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (ax, ay, bx, by) => ax * by - ay * bx;
const palette = ["#61efff", "#96ff70", "#ffe96a", "#fc7fe0", "#fff8ee"];
const bones = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],
  [10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];

export function intersection(from, to, a, b) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const sx = b.x - a.x, sy = b.y - a.y;
  const denominator = cross(dx, dy, sx, sy);
  if (Math.abs(denominator) < 1e-7) return null; // Collinear travel is a slide.
  const ax = a.x - from.x, ay = a.y - from.y;
  const t = cross(ax, ay, sx, sy) / denominator;
  const u = cross(ax, ay, dx, dy) / denominator;
  // The open start prevents a finger leaving its previous hit from sounding twice.
  if (t <= 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + u * sx, y: a.y + u * sy, u, t };
}

export class StringEngine {
  constructor(audio, onChange = () => {}, onNote = () => {}) {
    this.audio = audio;
    this.onChange = onChange;
    this.onNote = onNote;
    this.strings = [];
    this.ringing = new Set();
    this.particles = [];
    this.grabs = new Map();
    this.blocked = new Set();
    this.pinching = new Set();
    this.preview = null;
    this.width = this.height = 1;
    this.version = 0;
    this.nextId = 1;
    this.mode = "continuous";
  }

  get minimumLength() { return clamp(Math.min(this.width, this.height) * 0.075, 30, 60); }
  bound(p) { return { x: clamp(p.x, 0, this.width), y: clamp(p.y, 0, this.height) }; }
  frequency(s) { return pitchForLength(distance(s.a, s.b), Math.hypot(this.width, this.height), this.mode); }
  retune(s) {
    const hz = this.frequency(s);
    if (Math.abs(hz - s.hz) > 0.005) {
      s.hz = hz;
      this.audio.tune(s.id, hz);
      this.onNote(s, false);
    }
  }
  setMode(mode) { this.mode = mode; for (const s of this.strings) this.retune(s); }

  resize(width, height) {
    if (width <= 0 || height <= 0 || (width === this.width && height === this.height)) return;
    const rx = width / this.width, ry = height / this.height;
    this.width = width; this.height = height;
    for (const s of this.strings) {
      for (const p of [s.a, s.b]) { p.x *= rx; p.y *= ry; }
      this.retune(s);
    }
    this.particles.length = 0;
    this.cancelGestures();
    this.version++;
  }

  add(a, b) {
    a = this.bound(a); b = this.bound(b);
    if (distance(a, b) < this.minimumLength) return null;
    const s = { id: this.nextId++, a, b, hz: 0, waves: [], color: 0, hits: new Map() };
    s.hz = this.frequency(s);
    this.strings.push(s);
    this.version++;
    this.onChange();
    return s;
  }

  cancelGestures() {
    for (const id of this.pinching) this.blocked.add(id);
    this.preview = null;
    this.grabs.clear();
    this.version++;
  }

  remove(all = false) {
    this.cancelGestures();
    const removed = all ? this.strings.splice(0) : this.strings.splice(-1);
    for (const s of removed) { this.ringing.delete(s); this.audio.damp(s.id); }
    if (all) this.particles.length = 0;
    this.version++;
    this.onChange();
  }

  endpointAt(p) {
    let best = null;
    let radius = clamp(Math.min(this.width, this.height) * 0.058, 25, 40);
    for (const s of this.strings) for (const end of ["a", "b"]) {
      const d = distance(p, s[end]);
      if (d > radius) continue;
      let occupied = false;
      for (const grab of this.grabs.values()) if (grab.s === s && grab.end === end) occupied = true;
      if (!occupied) { best = { s, end }; radius = d; }
    }
    return best;
  }

  move(grab, p) {
    grab.s[grab.end] = this.bound(p);
    this.retune(grab.s);
  }

  hold(id, grab) {
    if (this.grabs.has(id)) return;
    this.grabs.set(id, grab);
    this.version++;
  }

  release(id) { if (this.grabs.delete(id)) this.version++; }

  handleHands(hands, time) {
    this.pinching = new Set(hands.filter(h => h.pinched).map(h => h.id));
    for (const id of this.blocked) if (!this.pinching.has(id)) this.blocked.delete(id);
    for (const id of this.grabs.keys()) if (!this.pinching.has(id)) this.release(id);

    if (this.preview) {
      const draft = this.preview;
      const first = hands.find(h => h.id === draft.ids[0]);
      const second = hands.find(h => h.id === draft.ids[1]);
      // Release can open the thumb/index midpoint substantially. Keep the last
      // pinched location of that hand, updating the still-held endpoint normally.
      if (first?.pinched) draft.a = this.bound(first.pinch);
      if (second?.pinched) draft.b = this.bound(second.pinch);
      if (!first?.pinched || !second?.pinched) {
        this.preview = null;
        if (first && second) this.add(draft.a, draft.b);
        for (const h of [first, second]) if (h?.pinched) this.blocked.add(h.id);
      }
    } else {
      // Existing endpoints have first claim, even if both pinches arrive in one frame.
      for (const h of hands) {
        if (!h.pinched || this.blocked.has(h.id)) continue;
        const grab = this.grabs.get(h.id) ?? this.endpointAt(h.pinch);
        if (grab) { this.hold(h.id, grab); this.move(grab, h.pinch); }
      }
      if (hands.length === 2 && hands.every(h => h.pinched && !this.grabs.has(h.id) && !this.blocked.has(h.id))) {
        this.preview = { ids: hands.map(h => h.id), a: this.bound(hands[0].pinch), b: this.bound(hands[1].pinch) };
      }
    }
    for (const h of hands) if (!h.pinched) for (const f of h.fingers) {
      if (f.previous) this.sweep(h.id * 32 + f.tip, f.previous, f.current, f.dt, time);
    }
  }

  sweep(key, previous, current, dt, time) {
    if (dt <= 0 || dt > 210) return;
    const travelled = distance(previous, current);
    if (travelled < Math.max(1.5, Math.min(this.width, this.height) * 0.002)) return;
    const speed = travelled * 1000 / dt;
    if (speed < 30) return;
    const velocity = clamp((speed / Math.max(300, Math.min(this.width, this.height)) - 0.045) / 2.2, 0.015, 1);
    for (const s of this.strings) {
      if (time - (s.hits.get(key) ?? -Infinity) < 120) continue;
      const hit = intersection(previous, current, s.a, s.b);
      if (!hit) continue;
      s.hits.set(key, time);
      this.pluck(s, hit, velocity, time);
    }
  }

  pluck(s, hit, velocity, time) {
    const pitch = clamp(Math.log2(s.hz / 75) / Math.log2(1100 / 75), 0, 1);
    const colorPosition = (Math.log2(s.hz / 75) * 0.47 + velocity * 0.19) % 1;
    s.color = Math.floor(colorPosition * palette.length);
    const amplitude = (3 + 19 * velocity) * clamp(Math.min(this.width, this.height) / 620, 0.62, 1.4);
    if (s.waves.length === 4) s.waves.shift();
    s.waves.push({ start: time, amplitude, u: hit.u, rate: 6 + pitch * 5, velocity });
    if (!this.ringing.has(s)) { this.ringing.add(s); this.version++; }
    this.audio.pluck(s.id, s.hz, velocity, hit.u, 0.12 + 0.76 * hit.x / this.width);
    this.onNote(s, true);
    const count = Math.round(12 + 18 * velocity);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * 2 * Math.PI;
      const speed = (30 + Math.random() * 165) * (0.35 + velocity);
      const life = 0.22 + Math.random() * 0.46;
      this.particles.push({ x: hit.x, y: hit.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        radius: 1 + Math.random() * 1.7, life, maxLife: life, color: s.color });
    }
    if (this.particles.length > 1800) this.particles.splice(0, this.particles.length - 1800);
  }

  advance(time, dt) {
    for (const s of this.ringing) {
      while (s.waves.length && time - s.waves[0].start > 1500) s.waves.shift();
      if (!s.waves.length) { this.ringing.delete(s); this.version++; }
    }
    const damping = Math.exp(-2.9 * dt);
    let keep = 0;
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vx *= damping; p.vy = p.vy * damping + 70 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      this.particles[keep++] = p;
    }
    this.particles.length = keep;
  }
}

function line(ctx, a, b) { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
function dot(ctx, p, r) { ctx.moveTo(p.x + r, p.y); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); }

function drawFilaments(ctx, strings, ringing, dpr) {
  ctx.save(); ctx.lineCap = "round";
  ctx.beginPath();
  for (const s of strings) if (!ringing.has(s.source || s)) line(ctx, s.a, s.b);
  // A fine dark sleeve keeps the warm filament legible over bright camera pixels.
  ctx.strokeStyle = "#1720148a"; ctx.lineWidth = 3.6; ctx.stroke();
  ctx.shadowColor = "#ffe5a5"; ctx.shadowBlur = 5 * dpr;
  ctx.strokeStyle = "#ebcf8fc9"; ctx.lineWidth = 2.15; ctx.stroke();
  ctx.shadowBlur = 0; ctx.strokeStyle = "#fffae0"; ctx.lineWidth = 1.1; ctx.stroke();

  // Small ferrules give each end a distinct rim, shaded inset, and pinpoint core.
  ctx.beginPath();
  for (const s of strings) { dot(ctx, s.a, 5.5); dot(ctx, s.b, 5.5); }
  ctx.fillStyle = "#18231de6"; ctx.fill();
  ctx.strokeStyle = "#fbe7af"; ctx.lineWidth = 1.1; ctx.stroke();
  ctx.beginPath();
  for (const s of strings) { dot(ctx, s.a, 2.2); dot(ctx, s.b, 2.2); }
  ctx.shadowBlur = 4 * dpr; ctx.shadowColor = "#fff9cb";
  ctx.fillStyle = "#fffbe9"; ctx.fill(); ctx.restore();
}

function sparkSprite(color) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, "white"); gradient.addColorStop(0.18, color);
  gradient.addColorStop(0.37, color + "ae"); gradient.addColorStop(1, color + "00");
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 32, 32);
  return canvas;
}

export class InstrumentRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    // Present the whole scene together. A front-buffer effects overlay can hide
    // the camera and resting strings on hardware-composited browser surfaces.
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.idle = document.createElement("canvas");
    this.cameraFrame = document.createElement("canvas");
    this.cameraCtx = this.cameraFrame.getContext("2d", { alpha: false });
    this.cameraTime = -1;
    this.sprites = palette.map(sparkSprite);
    this.cachedVersion = -1;
    for (const layer of [canvas, this.idle]) {
      layer.addEventListener("contextrestored", () => {
        this.setScale(layer);
        this.cachedVersion = -1;
      });
    }
    this.cameraFrame.addEventListener("contextrestored", () => { this.cameraTime = -1; });
  }

  resize(width, height, dpr) {
    this.width = width; this.height = height; this.dpr = dpr;
    for (const c of [this.canvas, this.idle]) {
      c.width = Math.round(width * dpr); c.height = Math.round(height * dpr);
      this.setScale(c);
    }
    this.cachedVersion = -1;
  }

  setScale(layer) {
    if (this.width && this.height) {
      layer.getContext("2d").setTransform(layer.width / this.width, 0, 0, layer.height / this.height, 0, 0);
    }
  }

  clearCamera() {
    this.cameraTime = -1;
    this.cameraFrame.width = this.cameraFrame.height = 0;
  }

  drawBackground(video) {
    const ctx = this.ctx, frame = this.cameraFrame;
    if (video && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
      const resized = frame.width !== video.videoWidth || frame.height !== video.videoHeight;
      if (resized) {
        frame.width = video.videoWidth; frame.height = video.videoHeight;
        this.cameraTime = -1;
      }
      if (this.cameraTime !== video.currentTime) {
        try {
          this.cameraCtx.drawImage(video, 0, 0, frame.width, frame.height);
          this.cameraTime = video.currentTime;
        } catch (error) {
          // A decoder can briefly withdraw the frame during a camera resize.
          if (error.name !== "InvalidStateError") throw error;
        }
      }
    }
    if (!video || this.cameraTime < 0) {
      ctx.clearRect(0, 0, this.width, this.height);
      return;
    }
    // Match the centered cover crop used by projectPoint. Only camera pixels
    // are mirrored. All screen-space strings and landmarks draw after restore.
    const scale = Math.max(this.width / frame.width, this.height / frame.height);
    const w = frame.width * scale, h = frame.height * scale;
    ctx.save();
    ctx.translate(this.width, 0); ctx.scale(-1, 1);
    ctx.drawImage(frame, (this.width - w) / 2, (this.height - h) / 2, w, h);
    ctx.restore();
  }

  cacheIdle(engine) {
    const ctx = this.idle.getContext("2d");
    ctx.clearRect(0, 0, this.width, this.height);
    const held = new Set(Array.from(engine.grabs.values(), g => g.s));
    drawFilaments(ctx, held.size ? engine.strings.filter(s => !held.has(s)) : engine.strings, engine.ringing, this.dpr);
    this.cachedVersion = engine.version; this.cachedEngine = engine;
  }

  wave(s, time) {
    const ctx = this.ctx, dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
    const length = Math.max(1, Math.hypot(dx, dy));
    const segments = clamp(Math.ceil(length / 9), 20, 120);
    const modes = [0, 0, 0, 0], trailingModes = [0, 0, 0, 0];
    let energy = 0;
    for (const w of s.waves) {
      const age = Math.max(0, time - w.start) / 1000, decay = Math.exp(-4 * age);
      energy += (0.5 + 0.5 * w.velocity) * decay;
      for (let n = 1; n <= 4; n++) {
        const height = w.amplitude * decay * Math.sin(n * Math.PI * clamp(w.u, 0.04, 0.96)) / (n * n);
        const omega = 2 * Math.PI * w.rate * n;
        modes[n - 1] += height * Math.cos(omega * age);
        trailingModes[n - 1] += height * Math.cos(omega * Math.max(0, age - 0.013));
      }
    }
    const last = s.waves[s.waves.length - 1], age = Math.max(0, time - last.start) / 1000;
    const attack = last.amplitude * 0.43 * Math.exp(-8 * age);
    const wire = new Path2D(), echo = new Path2D();
    wire.moveTo(s.a.x, s.a.y); echo.moveTo(s.a.x, s.a.y);
    for (let i = 1; i < segments; i++) {
      const u = i / segments;
      let offset = 0, trail = 0;
      for (let n = 1; n <= 4; n++) {
        const harmonic = Math.sin(n * Math.PI * u);
        offset += modes[n - 1] * harmonic; trail += trailingModes[n - 1] * harmonic;
      }
      // The attack travels away from the pick and dissolves into the standing modes.
      const front = Math.abs(u - last.u) - age * 1.8;
      if (age < 0.38 && Math.abs(front) < 0.18) {
        const envelope = (1 - (front / 0.18) ** 2) ** 2;
        offset += attack * envelope * Math.sin(42 * front + 0.6) * Math.sin(Math.PI * u);
      }
      const x = s.a.x + u * dx, y = s.a.y + u * dy;
      wire.lineTo(x - dy / length * offset, y + dx / length * offset);
      echo.lineTo(x - dy / length * trail, y + dx / length * trail);
    }
    wire.lineTo(s.b.x, s.b.y); echo.lineTo(s.b.x, s.b.y);
    const intensity = Math.min(1, energy * 1.8), color = palette[s.color];
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "#1720148a"; ctx.lineWidth = 3.6; ctx.stroke(wire);
    ctx.strokeStyle = "#ebcf8fc9"; ctx.lineWidth = 2.15; ctx.shadowColor = "#ffe5a5"; ctx.shadowBlur = 5 * this.dpr; ctx.stroke(wire);
    ctx.shadowBlur = 0; ctx.strokeStyle = "#fffae0"; ctx.lineWidth = 1.1; ctx.stroke(wire);
    ctx.globalAlpha = intensity; ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.stroke(wire);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = intensity * 0.32; ctx.strokeStyle = color; ctx.lineWidth = 1.1; ctx.stroke(echo);
    ctx.globalAlpha = intensity * 0.46; ctx.shadowColor = color; ctx.shadowBlur = 11 * this.dpr;
    ctx.lineWidth = 4.3; ctx.stroke(wire);
    ctx.shadowBlur = 0; ctx.globalAlpha = intensity; ctx.strokeStyle = "#fffcee"; ctx.lineWidth = 0.85; ctx.stroke(wire);
    // A brief glint follows the real position of the pick along the string.
    if (age >= 0 && age < 0.19) {
      const x = s.a.x + dx * last.u, y = s.a.y + dy * last.u;
      const r = (8 + 12 * last.velocity) * (1 - age / 0.2);
      ctx.globalAlpha = Math.max(0, 1 - age / 0.19);
      ctx.drawImage(this.sprites[s.color], x - r, y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  draw(engine, hands, showSkeleton, time, pointerPreview, video = null) {
    const ctx = this.ctx;
    this.drawBackground(video);
    if (this.cachedVersion !== engine.version || this.cachedEngine !== engine) this.cacheIdle(engine);
    if (engine.strings.length) ctx.drawImage(this.idle, 0, 0, this.width, this.height);
    // Only grabbed strings move between measurements. Keep the rest in one
    // cached layer, even when a player drags a node across a large instrument.
    const held = new Map();
    for (const [id, grab] of engine.grabs) {
      let shape = held.get(grab.s);
      if (!shape) { shape = { ...grab.s, source: grab.s }; held.set(grab.s, shape); }
      const hand = hands.find(h => h.id === id);
      if (hand) shape[grab.end] = engine.bound(hand.visualPinch);
    }
    if (held.size) drawFilaments(ctx, [...held.values()], engine.ringing, this.dpr);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    for (const s of engine.ringing) this.wave(held.get(s) || s, time);
    const draft = engine.preview || pointerPreview;
    if (draft) {
      const a = draft.ids ? hands.find(h => h.id === draft.ids[0])?.visualPinch ?? draft.a : draft.a;
      const b = draft.ids ? hands.find(h => h.id === draft.ids[1])?.visualPinch ?? draft.b : draft.b;
      ctx.beginPath(); line(ctx, a, b); dot(ctx, a, 6); dot(ctx, b, 6);
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "#182518ad"; ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = "#dbffa4"; ctx.lineWidth = 1.8; ctx.shadowColor = "#a9ff59"; ctx.shadowBlur = 8 * this.dpr;
      ctx.stroke(); ctx.shadowBlur = 0; ctx.globalCompositeOperation = "lighter";
    }
    ctx.strokeStyle = "#b6ff88"; ctx.lineWidth = 1.8; ctx.beginPath();
    for (const g of engine.grabs.values()) dot(ctx, held.get(g.s)[g.end], 9);
    ctx.stroke();
    for (const p of engine.particles) {
      const r = p.radius * 2;
      ctx.globalAlpha = Math.min(1, 1.5 * p.life / p.maxLife);
      if (p.life > p.maxLife * 0.5 && Math.abs(p.vx) + Math.abs(p.vy) > 70) {
        ctx.strokeStyle = palette[p.color]; ctx.lineWidth = 0.85;
        ctx.beginPath(); ctx.moveTo(p.x - p.vx * 0.038, p.y - p.vy * 0.038); ctx.lineTo(p.x, p.y); ctx.stroke();
      }
      ctx.drawImage(this.sprites[p.color], p.x - r, p.y - r, r * 2, r * 2);
      ctx.fillStyle = "#fffde8"; ctx.fillRect(p.x - 0.45, p.y - 0.45, 0.9, 0.9);
    }
    ctx.restore();
    if (showSkeleton) for (const h of hands) {
      ctx.lineWidth = 2.1; ctx.strokeStyle = "#53ff63";
      ctx.beginPath(); for (const [a, b] of bones) line(ctx, h.visual[a], h.visual[b]); ctx.stroke();
      ctx.fillStyle = "#ff4e49"; ctx.beginPath();
      for (const point of h.visual) dot(ctx, point, 3.1);
      ctx.fill();
    }
  }
}
