// Imported lazily in a worker, or on the UI thread when worker WebGL is unavailable.
const vendor = new URL("../vendor/mediapipe/", import.meta.url);

function softwareGraphics(onWorker) {
  const canvas = onWorker ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
  if (!gl) return true;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return /swiftshader|llvmpipe|softpipe|software|basic render driver|\bwarp\b/i.test(renderer);
}

export async function createLandmarker(onWorker = false, probeFrame = null) {
  const { FilesetResolver, HandLandmarker } = await import(new URL("vision_bundle.mjs", vendor).href);
  const files = await FilesetResolver.forVisionTasks(new URL("wasm", vendor).href);
  const options = {
    runningMode: "VIDEO", numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5
  };
  const order = softwareGraphics(onWorker) ? ["CPU", "GPU"] : ["GPU", "CPU"];
  let lastError, candidate;
  for (const delegate of order) {
    let task;
    try {
      task = await HandLandmarker.createFromOptions(files, {
        ...options, ...(onWorker ? { canvas: new OffscreenCanvas(1, 1) } : {}),
        baseOptions: { delegate, modelAssetPath: new URL("hand_landmarker.task", vendor).href }
      });
      if (!probeFrame) return task;
      // Warm up before revealing the live view. Some browsers expose a GPU
      // delegate backed by software. Measure after compilation, on the real feed.
      task.detectForVideo(probeFrame, 1);
      const start = performance.now();
      task.detectForVideo(probeFrame, 2);
      const cost = performance.now() - start;
      if (candidate) {
        const keep = cost < candidate.cost ? task : candidate.task;
        (keep === task ? candidate.task : task).close();
        return keep;
      }
      if (delegate === "CPU" || cost <= 40) return task;
      candidate = { task, cost };
    } catch (error) { lastError = error; task?.close(); }
  }
  if (candidate) return candidate.task;
  throw lastError;
}

export function detectHands(task, frame, time) {
  const result = task.detectForVideo(frame, time);
  return result.landmarks.map((points, i) => ({
    points, label: result.handedness[i]?.[0]?.categoryName ?? ""
  }));
}
