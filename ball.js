// Global ball model reference
let ballModel = null;
let ballModelPromise = null;

// Previous frame grayscale/luma buffer for motion tracking
let prevFrameData = null;
let prevFrameSize = { w: 0, h: 0 };
let lastKnownBall = null;

// Ball tracking history
const ballHistory = [];
window.ballHistory = ballHistory;

// Load custom TensorFlow.js ball model if hosted; returns null if unavailable
async function loadBallModel() {
  if (ballModel) return ballModel;
  if (ballModelPromise) return ballModelPromise;

  ballModelPromise = (async () => {
    if (typeof tf === "undefined" || typeof tf.loadGraphModel !== "function") {
      return null;
    }
    // Example when you have a hosted model:
    // ballModel = await tf.loadGraphModel("models/bowling-ball/model.json");
    ballModel = null;
    return ballModel;
  })().catch(err => {
    ballModelPromise = null;
    console.warn("Ball model not loaded; using motion fallback:", err);
    return null;
  });

  return ballModelPromise;
}

window.loadBallModel = loadBallModel;

function resetBallTrackerState() {
  prevFrameData = null;

  prevFrameSize = {
    w: 0,
    h: 0
  };

  lastKnownBall = null;
  
  // Clear recorded positions for the next video
  ballHistory.length = 0;
}

/**
 * Extracts a downsampled grayscale grid from `frameTensor` ([h, w, 3])
 * without disposing `frameTensor` (owned by analysis.js).
 */
function sampleGrayscaleGrid(frameTensor, gridW = 160, gridH = 90) {
  const graySmall = tf.tidy(() => {
    const floatFrame = tf.cast(frameTensor, "float32");

    const resized = tf.image.resizeBilinear(
      floatFrame,
      [gridH, gridW]
    );

    const weights = tf.tensor3d(
      [0.299, 0.587, 0.114],
      [1, 1, 3]
    );

    const weighted = tf.mul(resized, weights);
    const grayscale = tf.sum(weighted, -1);

    return grayscale;
  });

  const data = graySmall.dataSync();
  graySmall.dispose();

  return data;
}

/**
 * Finds the strongest moving region consistent with a bowling ball
 * using frame-to-frame luminance change and continuity with prior detections.
 */
function detectBallByMotion(frameTensor) {
  const [srcH, srcW] = frameTensor.shape;
  const gridW = 160;
  const gridH = 90;
  const curr = sampleGrayscaleGrid(frameTensor, gridW, gridH);

  if (!prevFrameData || prevFrameSize.w !== gridW || prevFrameSize.h !== gridH) {
    prevFrameData = curr;
    prevFrameSize = { w: gridW, h: gridH };
    return null;
  }

  const diffThreshold = 22;
  const cellSize = 4; // 40x22 coarse cells
  const cols = Math.floor(gridW / cellSize);
  const rows = Math.floor(gridH / cellSize);
  const cellCounts = new Int32Array(rows * cols);

  for (let y = 0; y < gridH; y++) {
    const rowOffset = y * gridW;
    const cy = Math.min(rows - 1, Math.floor(y / cellSize));
    for (let x = 0; x < gridW; x++) {
      const idx = rowOffset + x;
      if (Math.abs(curr[idx] - prevFrameData[idx]) >= diffThreshold) {
        const cx = Math.min(cols - 1, Math.floor(x / cellSize));
        cellCounts[cy * cols + cx]++;
      }
    }
  }

  prevFrameData = curr;

  // Score 2x2 cell neighborhoods (roughly ball-sized motion clusters)
  let bestScore = 0;
  let bestBox = null;

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const activePixels =
        cellCounts[r * cols + c] +
        cellCounts[r * cols + (c + 1)] +
        cellCounts[(r + 1) * cols + c] +
        cellCounts[(r + 1) * cols + (c + 1)];

      // Require meaningful motion, while ignoring full-screen background shake
      if (activePixels < 8 || activePixels > 150) continue;

      const gx = c * cellSize;
      const gy = r * cellSize;
      const gw = cellSize * 2;
      const gh = cellSize * 2;

      const x = (gx / gridW) * srcW;
      const y = (gy / gridH) * srcH;
      const w = Math.max(20, (gw / gridW) * srcW);
      const h = Math.max(20, (gh / gridH) * srcH);
      const cx = x + w / 2;
      const cy = y + h / 2;

      let continuityBonus = 0;
      if (lastKnownBall) {
        const dist = Math.hypot(cx - lastKnownBall.cx, cy - lastKnownBall.cy);
        const maxStep = Math.max(80, srcW * 0.25);
        if (dist <= maxStep) {
          continuityBonus = (1 - dist / maxStep) * 40;
        }
      }

      const score = activePixels + continuityBonus;
      if (score > bestScore) {
        bestScore = score;
        bestBox = {
          x,
          y,
          w,
          h,
          cx,
          cy,
          confidence: Math.min(0.95, activePixels / 80)
        };
      }
    }
  }

  if (!bestBox || bestScore < 12) {
    return null;
  }

  lastKnownBall = { cx: bestBox.cx, cy: bestBox.cy };
  return {
    x: bestBox.x,
    y: bestBox.y,
    w: bestBox.w,
    h: bestBox.h,
    confidence: bestBox.confidence
  };
}

/**
 * Detects the bowling ball from a [h, w, 3] tensor.
 * Do NOT dispose `frameTensor` here; `analysis.js` owns its lifecycle.
 * Returns { x, y, w, h, confidence } (top-left origin) or null when not found.
 */
async function detectBall(frameTensor) {
  if (
    !frameTensor ||
    !Array.isArray(frameTensor.shape) ||
    frameTensor.shape.length < 2
  ) {
    return null;
  }

  if (!ballModel && !ballModelPromise) {
    await loadBallModel();
  }

  // If a custom TF.js object detection model is loaded, run it here
  if (ballModel) {
    // Wire your model's input preprocessing and output decoding here
  }

  const [h, w] = frameTensor.shape;
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) {
    return null;
  }

  return detectBallByMotion(frameTensor);
}

// Store ball positions (uses video time `t` in seconds when provided)
window.recordBallPoint = function (x, y, t = null) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;

  ballHistory.push({
    x,
    y,
    t: Number.isFinite(t) ? t : performance.now() / 1000
  });

  if (ballHistory.length > 300) {
    ballHistory.shift();
  }
};

// Calculate ball speed in pixels per second using recorded timestamps
window.calculateBallSpeed = function () {
  if (ballHistory.length < 2) {
    return 0;
  }

  const a = ballHistory[ballHistory.length - 2];
  const b = ballHistory[ballHistory.length - 1];

  const distance = Math.hypot(
    b.x - a.x,
    b.y - a.y
  );

  const dt = b.t - a.t;

  // Reject invalid timestamps
  if (
    !Number.isFinite(dt) ||
    dt <= 0 ||
    dt > 0.25
  ) {
    return 0;
  }

  // Reject implausibly large tracking jumps
  const maxDistance = 150;

  if (distance > maxDistance) {
    return 0;
  }

  return distance / dt;
};

// Expose globally
window.detectBall = detectBall;