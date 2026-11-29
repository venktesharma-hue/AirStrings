const FINGERS = [8, 12, 16, 20];
const MAX_GAP = 210;
const palmIds = [0, 5, 9, 13, 17];
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const palmCenter = points => palmIds.reduce((p, i) => ({
  x: p.x + points[i].x / 5, y: p.y + points[i].y / 5
}), { x: 0, y: 0 });

// Inference sees the uncropped, unmirrored camera. Match CSS object-fit:cover,
// centered object-position, and the single horizontal flip on the video.
export function projectPoint(p, view) {
  const scale = Math.max(view.width / view.videoWidth, view.height / view.videoHeight);
  return {
    x: view.width / 2 + (0.5 - p.x) * view.videoWidth * scale,
    y: view.height / 2 + (p.y - 0.5) * view.videoHeight * scale
  };
}

// Two slots keep per-finger identities stable even if detector order changes.
// Label agreement is a weak cue. Predicted palm position does most of the work.
export class HandHistory {
  constructor() { this.reset(); }
  reset() { this.slots = [null, null]; }

  read(detections, time, view) {
    const palms = detections.map(d => palmCenter(d.points));
    const cost = (i, slot) => {
      const old = this.slots[slot];
      if (!old || time - old.time > 420) return 0.65;
      const elapsed = Math.min(time - old.time, 85);
      const dx = palms[i].x - old.palm.x - old.vx * elapsed;
      const dy = palms[i].y - old.palm.y - old.vy * elapsed;
      return Math.hypot(dx, dy * view.videoHeight / view.videoWidth)
        + (old.label && old.label !== detections[i].label ? 0.045 : 0);
    };
    let ids = [];
    if (detections.length === 2) ids = cost(0, 0) + cost(1, 1) <= cost(0, 1) + cost(1, 0) ? [0, 1] : [1, 0];
    else if (detections.length === 1) {
      const visible = [0, 1].filter(id => this.slots[id]?.visible && time - this.slots[id].time <= MAX_GAP);
      const sameSoloHand = visible.length === 1 && this.slots[visible[0]].label === detections[0].label;
      ids = [sameSoloHand ? visible[0] : cost(0, 0) <= cost(0, 1) ? 0 : 1];
    }

    const hands = detections.map(({ points, label }, i) => {
      const id = ids[i], old = this.slots[id];
      const dt = old ? time - old.time : 0;
      const continuous = Boolean(old?.visible && dt > 0 && dt <= MAX_GAP);
      const measured = points.map(p => projectPoint(p, view));
      const palmSpan = Math.max(8, distance(measured[0], measured[9]), distance(measured[5], measured[17]));
      const landmarks = measured.map((next, k) => {
        if (!continuous) return next;
        const prev = old.landmarks[k];
        // Hold still against subpixel jitter, then follow a fast stroke almost
        // immediately. Normalize speed by palm size for near and far players.
        const speed = 1000 * distance(prev, next) / (palmSpan * dt);
        const tau = 26 - 21 * Math.min(1, Math.max(0, speed - 0.12) / 2.8);
        const alpha = 1 - Math.exp(-dt / tau);
        return { x: prev.x + alpha * (next.x - prev.x), y: prev.y + alpha * (next.y - prev.y) };
      });
      // Classify the fresh measurement. Hysteresis already stabilizes the switch.
      const pinchRatio = distance(measured[4], measured[8]) / palmSpan;
      const pinched = pinchRatio < (continuous && old.pinched ? 0.52 : 0.31);
      const fingers = [];
      if (!pinched) for (const tip of FINGERS) {
        const pip = tip - 2, mcp = tip - 3;
        const extended = tip === 8 || (distance(landmarks[tip], landmarks[mcp]) > 1.23 * distance(landmarks[pip], landmarks[mcp])
          && distance(landmarks[tip], landmarks[0]) > 0.94 * distance(landmarks[pip], landmarks[0]));
        if (extended) fingers.push({ tip, current: landmarks[tip],
          previous: continuous && old.activeFingers.has(tip) ? old.landmarks[tip] : null, dt });
      }
      const motion = landmarks.map((point, k) => {
        if (!continuous || distance(point, old.landmarks[k]) < 0.6) return { x: 0, y: 0 };
        const vx = (point.x - old.landmarks[k].x) / dt, vy = (point.y - old.landmarks[k].y) / dt;
        const before = old.motion[k];
        const historyWeight = vx * before.x + vy * before.y > 0 ? 0.18 : 0;
        return { x: vx + historyWeight * (before.x - vx), y: vy + historyWeight * (before.y - vy) };
      });
      const palm = palms[i];
      this.slots[id] = { palm, label, time, landmarks, motion, pinched, visible: true,
        vx: continuous ? 0.5 * old.vx + 0.5 * (palm.x - old.palm.x) / dt : 0,
        vy: continuous ? 0.5 * old.vy + 0.5 * (palm.y - old.palm.y) / dt : 0,
        activeFingers: new Set(fingers.map(f => f.tip)) };
      return { id, landmarks, pinched, pinch: midpoint(landmarks[4], landmarks[8]), fingers, motion, time,
        maxLead: Math.min(34, dt * 1.15), maxOffset: Math.min(30, palmSpan * 0.22),
        visual: landmarks.map(p => ({ ...p })), visualPinch: { x: 0, y: 0 } };
    });
    for (let id = 0; id < 2; id++) if (this.slots[id] && !ids.includes(id)) this.slots[id].visible = false;
    return hands;
  }
}

// Project only the display pose to the next paint. Gesture decisions and pluck
// intersections keep their measured history, so prediction cannot invent notes.
export function prepareDisplayPose(hand, now) {
  const lead = Math.min(hand.maxLead, Math.max(0, now - hand.time));
  for (let k = 0; k < 21; k++) {
    const point = hand.landmarks[k], v = hand.motion[k];
    const horizon = Math.min(lead, hand.maxOffset / (Math.hypot(v.x, v.y) || 1));
    hand.visual[k].x = point.x + horizon * v.x;
    hand.visual[k].y = point.y + horizon * v.y;
  }
  hand.visualPinch.x = (hand.visual[4].x + hand.visual[8].x) / 2;
  hand.visualPinch.y = (hand.visual[4].y + hand.visual[8].y) / 2;
}

export class HandTracker {
  constructor(onResult, onError) {
    this.onResult = onResult;
    this.onError = onError;
    this.history = new HandHistory();
    this.epoch = 0;
    this.busy = false;
    this.closed = false;
    this.lastTime = -1;
    this.frameEdge = 640;
    this.directFrames = typeof VideoFrame === "function";
    this.slowFrames = 0;
    this.fastFrames = 0;
    this.mainInterval = 1000 / 45;
  }

  async initialize(video) {
    this.video = video;
    if (typeof Worker === "function" && typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function") {
      try {
        const probe = await this.frame(video, performance.now());
        if (this.closed) { probe.close(); return; }
        await this.initializeWorker(probe);
        return;
      } catch {
        this.worker?.terminate();
        this.worker = null;
      }
    }
    await this.initializeLocal();
  }

  async initializeLocal() {
    if (this.closed) return;
    const { createLandmarker, detectHands } = await import("./visionRuntime.js");
    if (this.closed) return;
    const task = await createLandmarker(false, this.video);
    if (this.closed) { task.close(); return; }
    this.task = task;
    this.detect = detectHands;
  }

  initializeWorker(probe) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./trackingWorker.js", import.meta.url));
      this.worker = worker;
      const timeout = setTimeout(() => reject(new Error("Worker initialization timed out.")), 25000);
      this.cancelInit = () => { clearTimeout(timeout); reject(new Error("Tracking stopped.")); };
      worker.onerror = event => { clearTimeout(timeout); reject(new Error(event.message)); };
      worker.onmessage = ({ data }) => {
        clearTimeout(timeout);
        this.cancelInit = null;
        if (data.type !== "ready") { reject(new Error(data.message)); return; }
        worker.onmessage = ({ data: message }) => {
          this.busy = false;
          if (this.closed) return;
          if (message.type === "error") { this.fallback(); return; }
          if (message.epoch === this.epoch) {
            this.adapt(performance.now() - message.time);
            this.onResult(message.hands, message.time);
          }
          if (this.reader) {
            const pending = this.pendingCapture;
            this.pendingCapture = null;
            if (pending) this.sendCapture(pending.frame, pending.time);
            return;
          }
          // Immediately sample the current video if a new frame appeared during
          // inference. There is one timestamp here, never a queue of old bitmaps.
          const latest = this.latest;
          this.latest = null;
          if (latest && performance.now() - latest.time < 48) this.submit(latest.video, latest.time);
        };
        worker.onerror = () => this.fallback();
        resolve();
      };
      worker.postMessage({ type: "init", probe }, [probe]);
    });
  }

  adapt(age) {
    this.slowFrames = age > 48 ? this.slowFrames + 1 : 0;
    this.fastFrames = age < 24 ? this.fastFrames + 1 : 0;
    if (this.slowFrames >= 4) {
      this.frameEdge = Math.max(416, this.frameEdge - 112); this.slowFrames = 0;
    } else if (this.fastFrames >= 75) {
      this.frameEdge = Math.min(640, this.frameEdge + 112); this.fastFrames = 0;
    }
  }

  dimensions(video) {
    const ratio = Math.min(1, this.frameEdge / Math.max(video.videoWidth, video.videoHeight, 1));
    return { width: Math.max(1, Math.round(video.videoWidth * ratio)), height: Math.max(1, Math.round(video.videoHeight * ratio)) };
  }

  frame(video, time) {
    // A transferable VideoFrame keeps the decoded camera surface in the media
    // pipeline. ImageBitmap is the compatibility path on older WebKit versions.
    if (this.directFrames) {
      try { return new VideoFrame(video, { timestamp: Math.round(time * 1000) }); }
      catch { this.directFrames = false; }
    }
    const { width, height } = this.dimensions(video);
    if (video.videoWidth === width && video.videoHeight === height) return createImageBitmap(video);
    return createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: "low" });
  }

  async fallback() {
    if (this.closed || !this.worker) return;
    this.stopCapture();
    this.worker.terminate();
    this.worker = null;
    this.busy = true;
    this.reset();
    try { await this.initializeLocal(); }
    catch (error) { if (!this.closed) this.onError(error); }
    finally { this.busy = false; }
  }

  // When exposed on Window, a track processor supplies decoded camera frames
  // before the video compositor. The ordinary video-frame path stays available.
  async readCamera(track) {
    if (!this.worker || !this.directFrames || typeof MediaStreamTrackProcessor !== "function") return;
    let reader;
    try {
      this.captureTrack = track.clone();
      const source = new MediaStreamTrackProcessor({ track: this.captureTrack, maxBufferSize: 1 });
      reader = this.reader = source.readable.getReader();
      this.captureSeen = performance.now();
      while (this.reader === reader) {
        const { value: frame, done } = await reader.read();
        if (done) break;
        const time = performance.now();
        this.captureSeen = time;
        if (this.reader !== reader || document.hidden) { frame.close(); continue; }
        if (this.busy) {
          this.pendingCapture?.frame.close();
          this.pendingCapture = { frame, time };
        } else this.sendCapture(frame, time);
      }
    } catch { /* The video element remains a frame source if direct capture ends. */ }
    finally { if (!reader || this.reader === reader) this.stopCapture(); }
  }

  sendCapture(frame, time) {
    if (!this.worker || performance.now() - time > 25) { frame.close(); return; }
    // Some mobile cameras expose rotated source frames while the video element
    // presents an upright image. Let the element normalize those orientations.
    const frameRatio = frame.displayWidth / frame.displayHeight;
    const videoRatio = this.video.videoWidth / this.video.videoHeight;
    if (frame.rotation || frame.flip || Math.abs(frameRatio - videoRatio) > 0.04) {
      frame.close(); this.directFrames = false; this.stopCapture(); return;
    }
    this.lastTime = time; this.busy = true; this.busySince = performance.now();
    try { this.worker.postMessage({ type: "frame", bitmap: frame, time, epoch: this.epoch, maxEdge: this.frameEdge }, [frame]); }
    catch { frame.close(); this.busy = false; this.directFrames = false; this.stopCapture(); }
  }

  stopCapture() {
    const reader = this.reader;
    this.reader = null;
    if (reader) reader.cancel().catch(() => {}).finally(() => reader.releaseLock());
    this.captureTrack?.stop(); this.captureTrack = null;
    this.pendingCapture?.frame.close(); this.pendingCapture = null;
  }

  // Drop frames under load. Queuing camera frames adds latency to every gesture.
  async submit(video, time) {
    if (this.closed || video.readyState < 2) return;
    if (this.busy && this.worker && performance.now() - this.busySince > 1800) { await this.fallback(); return; }
    if (this.reader && performance.now() - this.captureSeen > 650) this.stopCapture();
    if (this.reader || time <= this.lastTime) return;
    if (this.busy) { if (this.worker) this.latest = { video, time }; return; }
    if (!this.worker && !this.task) return;
    if (this.task && time - this.lastTime < this.mainInterval) return;
    this.lastTime = time;
    this.busy = true; this.busySince = performance.now();
    const epoch = this.epoch, worker = this.worker;
    try {
      if (worker) {
        const bitmap = await this.frame(video, time);
        if (this.closed || epoch !== this.epoch || worker !== this.worker) {
          bitmap.close(); this.busy = false; return;
        }
        try { worker.postMessage({ type: "frame", bitmap, time, epoch, maxEdge: this.frameEdge }, [bitmap]); }
        catch (error) { bitmap.close(); throw error; }
      } else {
        let input = video;
        const { width, height } = this.dimensions(video);
        const start = performance.now();
        if (width !== video.videoWidth || height !== video.videoHeight) {
          this.smallFrame ??= document.createElement("canvas");
          if (this.smallFrame.width !== width || this.smallFrame.height !== height) {
            this.smallFrame.width = width; this.smallFrame.height = height;
          }
          this.smallFrame.getContext("2d", { alpha: false }).drawImage(video, 0, 0, width, height);
          input = this.smallFrame;
        }
        const result = this.detect(this.task, input, time);
        const cost = performance.now() - start;
        this.mainInterval = Math.min(50, Math.max(1000 / 50, cost * 1.6));
        this.adapt(cost);
        this.busy = false;
        this.onResult(result, time);
      }
    } catch (error) {
      this.busy = false;
      if (this.closed) return;
      if (worker) await this.fallback();
      else this.onError(error);
    }
  }

  reset() {
    this.history.reset(); this.latest = null; this.epoch++;
    this.pendingCapture?.frame.close(); this.pendingCapture = null;
  }
  close() {
    this.closed = true;
    this.stopCapture();
    this.reset();
    this.cancelInit?.();
    this.worker?.terminate();
    this.task?.close();
    this.worker = this.task = null;
  }
}
