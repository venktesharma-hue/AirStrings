import { AudioEngine, noteName } from "./audioEngine.js";
import { HandTracker, prepareDisplayPose } from "./handTracker.js";
import { InstrumentRenderer, StringEngine } from "./stringEngine.js";

const $ = id => document.getElementById(id);
const body = document.body, stage = $("stage"), video = $("camera"), canvas = $("instrument");
const start = $("start-camera"), demoButton = $("try-demo"), skeleton = $("skeleton");
const renderer = new InstrumentRenderer(canvas);
const audio = new AudioEngine(updateAudioState);
const liveEngine = new StringEngine(audio, updateCounts, showNote);
let engine = liveEngine, mode = "standby", pitchMode = "continuous";
let generation = 0, stream = null, tracker = null, videoCallback = null;
let hands = [], previousVideoTime = -1, lastReceived = 0, lastNote = null;
let frameId = 0, lastPaint = 0, fpsStart = 0, frameCount = 0, scopeTime = 0;
let guideBeforeSession = true, pointer = null, pointerPreview = null, hover = null;
const samples = new Float32Array(512);
const scope = $("scope"), scopeCtx = scope.getContext("2d");
const active = () => mode === "live" || mode === "demo";
const presenting = () => active() || (mode === "starting" && stream !== null);
const announce = text => { $("announcement").textContent = text; };

function updateCounts() {
  $("string-count").textContent = String(engine.strings.length).padStart(2, "0");
  $("hand-count").textContent = hands.length + " / 2";
  $("undo").disabled = $("clear").disabled = engine.strings.length === 0;
  if (lastNote && !engine.strings.includes(lastNote)) { lastNote = null; $("last-note").textContent = "—"; }
  if (mode === "demo") setHint(engine.strings.length
    ? "Swipe across strings to play. Drag an endpoint to tune."
    : "Drag between two points to create a string.");
}

function showNote(s, plucked) {
  if (plucked) lastNote = s;
  if (lastNote === s) $("last-note").textContent = noteName(s.hz) + " · " + Math.round(s.hz) + " Hz";
}

function updateAudioState() {
  const running = active() && audio.context?.state === "running";
  $("audio-status").textContent = running ? "Active" : active() ? "Paused" : "Idle";
  $("resume-audio").hidden = !active() || running;
}

function setHint(message = "") {
  const el = $("stage-hint");
  if (el.textContent === message && el.hidden === !message) return;
  el.textContent = message;
  el.hidden = !message;
}

function setGuide(open) {
  $("guide-cards").hidden = !open;
  $("guide-toggle").setAttribute("aria-expanded", String(open));
  $("guide-toggle").querySelector("span").textContent = open ? "Hide guide" : "Show guide";
}
function setControls(open) {
  body.classList.toggle("controls-open", open);
  $("show-controls").setAttribute("aria-expanded", String(open));
}

function updateMode(next) {
  mode = next;
  body.dataset.mode = next;
  const loading = mode === "starting";
  $("launch").hidden = active();
  start.disabled = loading;
  demoButton.hidden = loading;
  $("cancel-start").hidden = !loading;
  $("exit-demo").hidden = mode !== "demo";
  $("view-name").textContent = mode === "demo" ? "Pointer demo" : "Performance view";
  $("camera-label").textContent = mode === "live" ? "Camera on" : "Camera off";
  updateAudioState();
  updateCounts();
}

function sizeStage() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(3800000 / (w * h))));
  if (renderer.width === w && renderer.height === h && renderer.dpr === dpr && engine.width === w && engine.height === h) return;
  engine.resize(w, h);
  renderer.resize(w, h, dpr);
  resetInput();
  drawStill();
}

function drawStill() {
  const ctx = renderer.ctx;
  if (presenting()) drawScene(performance.now());
  else ctx.clearRect(0, 0, renderer.width || 0, renderer.height || 0);
  drawScope();
}

function drawScene(now) {
  renderer.draw(engine, hands, skeleton.checked, now, pointerPreview, stream ? video : null);
}

function drawScope() {
  if (!scope.clientWidth || !scope.clientHeight) return;
  const w = scope.clientWidth, h = scope.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (scope.width !== Math.round(w * dpr) || scope.height !== Math.round(h * dpr)) {
    scope.width = Math.round(w * dpr); scope.height = Math.round(h * dpr);
  }
  scopeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  scopeCtx.clearRect(0, 0, w, h);
  scopeCtx.strokeStyle = active() ? "#c0f574" : "#789661";
  scopeCtx.lineWidth = 1.1; scopeCtx.beginPath();
  if (audio.analyser && active()) {
    audio.analyser.getFloatTimeDomainData(samples);
    for (let i = 0; i < samples.length; i += 2) {
      const x = i * w / (samples.length - 2), y = h * (0.5 - samples[i] * 1.8);
      if (i === 0) scopeCtx.moveTo(x, y); else scopeCtx.lineTo(x, y);
    }
  } else { scopeCtx.moveTo(0, h / 2 + 0.5); scopeCtx.lineTo(w, h / 2 + 0.5); }
  scopeCtx.stroke();
}

function resetInput() {
  tracker?.reset();
  hands = [];
  engine.cancelGestures();
  pointer = pointerPreview = hover = null;
  $("hand-count").textContent = "0 / 2";
}

function startPainting() {
  if (frameId) return;
  fpsStart = lastPaint = performance.now(); frameCount = 0;
  frameId = requestAnimationFrame(paint);
}

function paint(now) {
  if (!presenting()) { frameId = 0; return; }
  if (mode === "live") {
    if (typeof video.requestVideoFrameCallback !== "function" && !document.hidden && previousVideoTime !== video.currentTime) {
      previousVideoTime = video.currentTime;
      tracker?.submit(video, now);
    }
    if (hands.length && now - lastReceived > 340) resetInput();
  }
  const dt = Math.max(0, (now - lastPaint) / 1000);
  lastPaint = now;
  engine.advance(now, Math.min(1, dt));
  for (const hand of hands) prepareDisplayPose(hand, now);
  drawScene(now);
  frameCount++;
  if (now - fpsStart >= 650) {
    $("fps").textContent = String(Math.round(1000 * frameCount / (now - fpsStart)));
    frameCount = 0; fpsStart = now;
  }
  if (now - scopeTime > 44) { drawScope(); scopeTime = now; }
  frameId = requestAnimationFrame(paint);
}

function receiveHands(raw, time) {
  if (mode !== "live" || document.hidden || !video.videoWidth || !video.videoHeight) return;
  hands = tracker.history.read(raw, time, {
    width: engine.width, height: engine.height, videoWidth: video.videoWidth, videoHeight: video.videoHeight
  });
  lastReceived = performance.now();
  engine.handleHands(hands, lastReceived);
  const countLabel = hands.length + " / 2";
  if ($("hand-count").textContent !== countLabel) $("hand-count").textContent = countLabel;
  if (engine.strings.length || engine.preview) setHint();
  else setHint(hands.length === 2 ? "Pinch with both hands, stretch apart, then release." : "Bring both hands into view to create a string.");
}

function scheduleCameraFrames(ticket) {
  if (typeof video.requestVideoFrameCallback !== "function") return;
  const fresh = now => {
    if (ticket !== generation || mode !== "live") return;
    videoCallback = video.requestVideoFrameCallback(fresh);
    if (!document.hidden) tracker?.submit(video, now);
  };
  videoCallback = video.requestVideoFrameCallback(fresh);
}

function stopTracks(media) {
  for (const track of media?.getTracks() ?? []) { track.onended = null; track.stop(); }
}

function leave(message = "", focus = true) {
  const wasDemo = mode === "demo";
  generation++;
  cancelAnimationFrame(frameId); frameId = 0;
  if (videoCallback !== null) video.cancelVideoFrameCallback?.(videoCallback);
  videoCallback = null; previousVideoTime = -1;
  tracker?.close(); tracker = null;
  stopTracks(stream); stream = null;
  video.pause(); video.srcObject = null;
  renderer.clearCamera();
  stage.classList.remove("camera-ready");
  resetInput(); audio.close();
  engine = liveEngine;
  for (const s of engine.strings) { s.waves.length = 0; s.hits.clear(); }
  engine.ringing.clear(); engine.particles.length = 0; engine.version++;
  engine.setMode(pitchMode);
  lastNote = null; $("last-note").textContent = "—"; $("fps").textContent = "—";
  updateMode("standby");
  setControls(false); setGuide(guideBeforeSession); setHint();
  $("launch-copy").replaceChildren();
  if (message) $("launch-copy").textContent = message;
  else $("launch-copy").append("Shape strings with your hands.", document.createElement("br"), "Turn movement into music.");
  start.querySelector("span").textContent = message ? "Retry Camera & Audio" : "Start Camera & Audio";
  sizeStage(); drawStill();
  if (focus) (wasDemo ? demoButton : start).focus({ preventScroll: true });
  announce(message || "Session stopped.");
}

function failureMessage(error, phase) {
  if (error.name === "NotAllowedError" && phase === "camera") return "Camera access was blocked. Allow camera access in site settings, then retry.";
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") return "No camera was found. Connect a webcam or play the demo.";
  if (error.name === "NotReadableError" || error.name === "TrackStartError") return "The camera is busy. Close the app using it, then retry.";
  if (phase === "tracking") return "Hand tracking could not start. Check that the browser supports WebGL and the model files are available.";
  if (phase === "audio") return "Audio could not start. Open the studio over HTTPS or localhost, then try again.";
  return error.message || "The camera could not start. Reconnect it or play the demo.";
}

async function openCamera(ticket) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw new Error("Camera access needs HTTPS or localhost. Open the studio at a secure address.");
  const media = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: "user" }, width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 60 } }
  });
  // A dismissed startup screen can still receive a late permission response.
  if (ticket !== generation) { stopTracks(media); return; }
  stream = media; video.srcObject = media;
  const track = media.getVideoTracks()[0];
  if (!track) throw new Error("The camera did not provide a video track.");
  track.onended = () => { if (ticket === generation) leave("The camera disconnected. Reconnect it and start again."); };
  await video.play();
  if (ticket !== generation) return;
  stage.classList.add("camera-ready");
  $("camera-label").textContent = "Camera on";
  startPainting();
}

function addDemoStrings() {
  const w = engine.width, h = engine.height;
  for (let i = 0; i < 6; i++) {
    engine.add({ x: w * (0.20 + 0.137 * i), y: h * (0.19 + 0.025 * i) },
      { x: w * (0.10 + 0.134 * i), y: h * (0.83 - 0.031 * i) });
  }
}

async function begin(kind) {
  if (mode !== "standby") return;
  const ticket = ++generation;
  guideBeforeSession = !$("guide-cards").hidden;
  updateMode("starting");
  start.querySelector("span").textContent = kind === "live" ? "Starting camera…" : "Starting audio…";
  $("launch-copy").textContent = kind === "live" ? "Allow camera access to begin tracking your hands." : "Preparing your strings.";
  let phase = "audio";
  try {
    // Start both permission-sensitive operations in the original click handler.
    const unlocking = audio.unlock().catch(error => { throw { phase: "audio", error }; });
    const camera = kind === "live" ? openCamera(ticket).catch(error => { throw { phase: "camera", error }; }) : Promise.resolve();
    await Promise.all([unlocking, camera]);
    if (ticket !== generation) return;
    if (kind === "live") {
      phase = "tracking";
      start.querySelector("span").textContent = "Loading hand tracking…";
      $("launch-copy").textContent = "Preparing the on-device hand model.";
      tracker = new HandTracker(receiveHands, error => {
        if (ticket === generation) leave(failureMessage(error, "tracking"));
      });
      await tracker.initialize(video);
      if (ticket !== generation) return;
      setGuide(false);
    } else engine = new StringEngine(audio, updateCounts, showNote);
    engine.setMode(pitchMode);
    updateMode(kind); sizeStage();
    if (kind === "demo") addDemoStrings();
    else {
      setHint(engine.strings.length ? "" : "Bring both hands into view to create a string.");
      tracker.readCamera(stream.getVideoTracks()[0]);
      scheduleCameraFrames(ticket);
    }
    startPainting();
    (kind === "demo" ? $("exit-demo") : $("show-controls")).focus({ preventScroll: true });
    announce(kind === "demo" ? "Pointer demo ready." : "Camera and audio ready.");
  } catch (failure) {
    if (ticket === generation) leave(failureMessage(failure.error ?? failure, failure.phase ?? phase));
  }
}

start.addEventListener("click", () => begin("live"));
demoButton.addEventListener("click", () => begin("demo"));
for (const id of ["stop-camera", "cancel-start", "exit-demo"]) $(id).addEventListener("click", () => leave());
$("resume-audio").addEventListener("click", () => audio.unlock().then(updateAudioState).catch(() => leave("Audio was interrupted. Start again to reconnect it.")));
$("guide-toggle").addEventListener("click", () => setGuide($("guide-cards").hidden));
$("show-controls").addEventListener("click", () => { setControls(!body.classList.contains("controls-open")); drawScope(); });
$("close-controls").addEventListener("click", () => { setControls(false); $("show-controls").focus(); });
document.querySelectorAll('input[name="pitch"]').forEach(input => input.addEventListener("change", () => {
  pitchMode = input.value; engine.setMode(pitchMode); announce("Pitch mode " + pitchMode + ".");
}));
skeleton.addEventListener("change", () => announce("Hand skeleton " + (skeleton.checked ? "on." : "off.")));
function removeStrings(all) {
  if (mode === "starting") return;
  pointer = pointerPreview = hover = null;
  engine.remove(all);
  announce(all ? "Strings cleared." : "Last string removed.");
}
$("undo").addEventListener("click", () => removeStrings(false));
$("clear").addEventListener("click", () => removeStrings(true));
window.addEventListener("keydown", event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable) return;
  switch (event.key.toLowerCase()) {
    case "c": removeStrings(true); break;
    case "z": removeStrings(false); break;
    case "h": skeleton.checked = !skeleton.checked; skeleton.dispatchEvent(new Event("change")); break;
    case "escape":
      if (body.classList.contains("controls-open")) { setControls(false); $("show-controls").focus(); }
      else if (mode === "starting" || mode === "demo") leave();
      break;
    default: return;
  }
  event.preventDefault();
});

const fullscreen = $("fullscreen");
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { announce("Fullscreen is unavailable in this window."); }
});
document.addEventListener("fullscreenchange", () => {
  const full = Boolean(document.fullscreenElement);
  fullscreen.title = full ? "Exit fullscreen" : "Enter fullscreen";
  fullscreen.setAttribute("aria-label", fullscreen.title);
  $("screen-icon").setAttribute("href", "./src/assets/icons.svg#" + (full ? "contract" : "expand"));
  sizeStage();
});

// The demo exercises the same intersection, drag, audio and rendering paths.
// Camera sessions receive input exclusively from tracked hands.
function pointerPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return engine.bound({ x: e.clientX - rect.left, y: e.clientY - rect.top });
}
canvas.addEventListener("pointerdown", e => {
  if (mode !== "demo" || pointer || e.button !== 0) return;
  const p = pointerPoint(e), grab = engine.endpointAt(p);
  pointer = { id: e.pointerId, grab };
  canvas.setPointerCapture(e.pointerId);
  if (grab) { engine.hold("pointer", grab); engine.move(grab, p); }
  else if (e.shiftKey || !engine.strings.length) pointerPreview = { a: p, b: p };
  hover = { p, time: e.timeStamp, id: e.pointerId };
});
canvas.addEventListener("pointermove", event => {
  if (mode !== "demo" || (pointer && event.pointerId !== pointer.id)) return;
  const events = event.getCoalescedEvents?.();
  for (const e of events?.length ? events : [event]) {
    const p = pointerPoint(e);
    if (pointer?.grab) engine.move(pointer.grab, p);
    else if (pointerPreview) pointerPreview.b = p;
    else if (hover?.id === e.pointerId) {
      const dt = Math.min(80, e.timeStamp - hover.time);
      if (dt > 0) engine.sweep("pointer", hover.p, p, dt, e.timeStamp);
    }
    hover = { p, time: e.timeStamp, id: e.pointerId };
  }
});
function releasePointer(e) {
  if (pointer?.id !== e.pointerId) return;
  if (pointerPreview && e.type === "pointerup") engine.add(pointerPreview.a, pointerPoint(e));
  engine.release("pointer");
  pointer = pointerPreview = hover = null;
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(type, releasePointer);
canvas.addEventListener("pointerleave", () => { if (!pointer) hover = null; });

video.addEventListener("resize", () => { if (mode === "live") resetInput(); });
new ResizeObserver(sizeStage).observe(stage);
window.addEventListener("resize", sizeStage);
document.addEventListener("visibilitychange", () => {
  resetInput(); previousVideoTime = -1;
  fpsStart = lastPaint = performance.now(); frameCount = 0;
  if (!document.hidden && active()) updateAudioState();
});
window.addEventListener("pagehide", () => { if (mode !== "standby") leave("", false); });
sizeStage();
