// Classic worker so MediaPipe's WASM bootstrap can use importScripts.
let task, detect, surface, surfaceContext;

function analysisImage(frame, maxEdge) {
  const width = frame.displayWidth ?? frame.width, height = frame.displayHeight ?? frame.height;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  if (scale === 1) return frame;
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  if (!surface) {
    surface = new OffscreenCanvas(w, h);
    surfaceContext = surface.getContext("2d", { alpha: false, desynchronized: true });
  }
  if (surface.width !== w || surface.height !== h) { surface.width = w; surface.height = h; }
  surfaceContext.drawImage(frame, 0, 0, w, h);
  return surface;
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") {
      const runtime = await import("./visionRuntime.js");
      detect = runtime.detectHands;
      try { task = await runtime.createLandmarker(true, analysisImage(data.probe, 640)); }
      finally { data.probe?.close(); }
      self.postMessage({ type: "ready" });
    } else if (data.type === "frame") {
      try {
        const hands = detect(task, analysisImage(data.bitmap, data.maxEdge), data.time);
        self.postMessage({ type: "result", hands, time: data.time, epoch: data.epoch });
      } finally { data.bitmap.close(); }
    }
  } catch (error) {
    self.postMessage({ type: "error", message: error.message || String(error) });
  }
};
