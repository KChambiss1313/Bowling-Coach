// Global ball model reference
let ballModel = null;

// Load YOLO‑style tiny ball model from ./models/yolo-ball.json
async function loadBallModel() {
  return null;
}

// frameTensor: tf.Tensor3D from tf.browser.fromPixels(canvas)
async function detectBall(frameTensor) {
  const model = await loadBallModel();
  if (!model) return null;

  const [h, w] = frameTensor.shape;
  const input = tf.image.resizeBilinear(frameTensor, [192, 192])
    .div(255)
    .expandDims(0);

  const pred = model.execute(input);
  const boxes = (await pred.array())[0]; // [N, 5] => [x, y, w, h, conf]

  tf.dispose([input, pred]);

  if (!boxes || !boxes.length) return null;

  let best = boxes[0];
  for (let i = 1; i < boxes.length; i++) {
    if (boxes[i][4] > best[4]) best = boxes[i];
  }

  if (best[4] < 0.3) return null;

  return {
    x: best[0] * w,
    y: best[1] * h,
    w: best[2] * w,
    h: best[3] * h,
    confidence: best[4]
  };
}

// Expose globally
window.detectBall = detectBall;


