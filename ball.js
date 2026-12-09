// Global ball model reference
let ballModel = null;

// Ball tracking history
let ballHistory = [];

window.ballHistory = ballHistory;

// Load YOLO-style tiny ball model
async function loadBallModel() {
  return null;
}

// Detect ball
async function detectBall(frameTensor) {
  const [h, w] = frameTensor.shape;

  return {
    x: w * 0.5,
    y: h * 0.7,
    w: 35,
    h: 35,
    confidence: 1.0
  };

}

// Store ball positions
window.recordBallPoint = function (x, y) {
  ballHistory.push({
    x,
    y,
    t: performance.now()
  });

  if (ballHistory.length > 300) {
    ballHistory.shift();
  }

  console.log("Ball:", x, y);
};

// Calculate ball speed
window.calculateBallSpeed = function () {
  if (ballHistory.length < 2) return 0;

  const a = ballHistory[ballHistory.length - 2];
  const b = ballHistory[ballHistory.length - 1];

  const distance = Math.sqrt(
    (b.x - a.x) ** 2 +
    (b.y - a.y) ** 2
  );

  const dt = (b.t - a.t) / 1000;

  if (dt <= 0) return 0;

  return distance / dt;
};

// Expose globally
window.detectBall = detectBall;
