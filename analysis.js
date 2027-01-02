// =============================================
// BOWLING PERFORMANCE PRO
// REAR-VIEW ANALYSIS ENGINE
// =============================================

// Requires poseTracker.js and ball.js to load first.

const shotHistory = window.shotHistory || [];
window.shotHistory = shotHistory;

// =============================================
// THROWING HAND
// =============================================

let throwingHand =
  window.throwingHand === "left" ? "left" : "right";

window.throwingHand = throwingHand;

function setThrowingHand(hand) {
  throwingHand = hand === "left" ? "left" : "right";
  window.throwingHand = throwingHand;
  return throwingHand;
}

function getThrowingHand() {
  return window.throwingHand === "left"
    ? "left"
    : "right";
}

window.setThrowingHand = setThrowingHand;
window.getThrowingHand = getThrowingHand;

// =============================================
// TRACKING CONFIGURATION
// =============================================

const MIN_KP_SCORE = 0.5;
const MAX_TRACK_GAP = 0.25;

// =============================================
// ONE EURO FILTER
// =============================================

class OneEuroFilter1D {
  constructor({
    minCutoff = 1.2,
    beta = 0.04,
    dCutoff = 1
    } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  static alpha(cutoff, dt) {
    return 1 / (
      1 +
      1 / (
        2 *
        Math.PI *
        Math.max(cutoff, 0.00001) *
        Math.max(dt, 0.00001)
      )
    );
  }

  filter(x, t) {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(t)
    ) {
      return this.xPrev;
    }

    if (
      this.xPrev === null ||
      this.tPrev === null ||
      t <= this.tPrev ||
      t - this.tPrev > 0.5
    ) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = t;
      return x;
    }

    const dt = t - this.tPrev;
    const derivative = (x - this.xPrev) / dt;

    const da = OneEuroFilter1D.alpha(
      this.dCutoff,
      dt
    );

    const dx =
      da * derivative +
      (1 - da) * this.dxPrev;

    const a = OneEuroFilter1D.alpha(
      this.minCutoff + this.beta * Math.abs(dx),
      dt
    );

    this.xPrev =
      a * x +
      (1 - a) * this.xPrev;

    this.dxPrev = dx;
    this.tPrev = t;

    return this.xPrev;
  }
}

class OneEuroFilter2D {
  constructor(options = {}) {
    this.fx = new OneEuroFilter1D(options);
    this.fy = new OneEuroFilter1D(options);
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
  }

  filter(x, y, t) {
    return {
      x: this.fx.filter(x, t),
      y: this.fy.filter(y, t)
     };
  }
}

// =============================================
// SKELETON STABILIZATION
// =============================================

class SkeletonStabilizer {
  constructor() {
    this.filters = new Map();
  }

  stabilize(keypoints, time) {
    if (!Array.isArray(keypoints)) return [];

    return keypoints.map(kp => {
      if (
        !kp ||
        !kp.name ||
        !Number.isFinite(kp.x) ||
        !Number.isFinite(kp.y) ||
        !Number.isFinite(kp.score) ||
        kp.score < 0.5
      ) {
        return kp;
      }

      if (!this.filters.has(kp.name)) {
        this.filters.set(
          kp.name,
          new OneEuroFilter2D({
            minCutoff: 1.2,
            beta: 0.04,
            dCutoff: 1
          })
        );
      }
      
      const filter = this.filters.get(kp.name);

      const smoothed = filter.filter(
        kp.x,
        kp.y,
        time
      );

      return {
        ...kp,
        x: smoothed.x,
        y: smoothed.y
      };
    });
  }
}

// =============================================
// GENERAL HELPERS
// =============================================

function kpMap(keypoints) {
  return Object.fromEntries(
    (keypoints || []).map(k => [k.name, k])
  );
}

function validKp(k) {
  return k &&
    Number.isFinite(k.x) &&
    Number.isFinite(k.y) &&
    k.score >= MIN_KP_SCORE;
}

function average(values) {
  if (!values || !values.length) return null;

  return values.reduce(
    (sum, value) => sum + value,
    0
  ) / values.length;
}

function medianOfNumbers(values) {
  if (!values || !values.length) return null;

  const sorted = [...values].sort(
    (a, b) => a - b
  );

  const mid = Math.floor(sorted.length / 2);

  return sorted.length % 2
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function calculateSwingVariability(angles) {
  if (!angles || angles.length < 5) {
    return null;
  }

  const avg = average(angles);

  const variance = average(
    angles.map(angle =>
      Math.pow(angle - avg, 2)
    )
  );

  return Math.sqrt(variance);
}

function getSlideAnkleName(hand) {
  return hand === "left"
    ? "right_ankle"
    : "left_ankle";
}

function pushWithJumpGate(arr, value, maxDelta) {
  if (!Number.isFinite(value)) return;

  if (
    !arr.length ||
    Math.abs(value - arr[arr.length - 1]) <= maxDelta
  ) {
    arr.push(value);
  }
}

function computeFootDrift(ankleXs) {
  if (!ankleXs || ankleXs.length < 5) {
    return null;
  }
  
  return ankleXs[ankleXs.length - 1] - ankleXs[0];
}

// =============================================
// BALL BOX NORMALIZATION
// =============================================

function normalizeBallBox(ball) {
  if (
    !ball ||
    !Number.isFinite(ball.x) ||
    !Number.isFinite(ball.y)
  ) {
    return null;
  }

  const w =
    Number.isFinite(ball.w) && ball.w > 0
      ? ball.w
      : 24;

  const h =
    Number.isFinite(ball.h) && ball.h > 0
        ? ball.h
        : 24;

  if (ball.isCenter) {
    return {
      x: ball.x - w / 2,
      y: ball.y - h / 2,
      w,
      h,
      cx: ball.x,
      cy: ball.y,
      confidence: ball.confidence
    };
  }

   return {
    x: ball.x,
    y: ball.y,
    w,
    h,
    cx: ball.x + w / 2,
    cy: ball.y + h / 2,
    confidence: ball.confidence
  };
}

// =============================================
// BODY MEASUREMENTS
// =============================================

function lateralOffset(keypoints) {
  const by = kpMap(keypoints);

  const ls = by.left_shoulder;
  const rs = by.right_shoulder;
  const lh = by.left_hip;
  const rh = by.right_hip;

  if (![ls, rs, lh, rh].every(validKp)) {
    return null;
  }

  const shoulderWidth = Math.abs(rs.x - ls.x);

  if (shoulderWidth < 1) return null;

  const shoulderCenter = (ls.x + rs.x) / 2;
  const hipCenter = (lh.x + rh.x) / 2;

  return (
    (shoulderCenter - hipCenter) /
    shoulderWidth
  ) * 100;
}

function shoulderLineAngle(keypoints) {
  const by = kpMap(keypoints);

  const ls = by.left_shoulder;
  const rs = by.right_shoulder;

  if (!validKp(ls) || !validKp(rs)) {
    return null;
  }

  return Math.atan2(
    rs.y - ls.y,
    rs.x - ls.x
  ) * 180 / Math.PI;
}

function swingPlaneAngle(
  keypoints,
  hand = getThrowingHand()
) {
  const by = kpMap(keypoints);

  const shoulder = by[`${hand}_shoulder`];
  const wrist = by[`${hand}_wrist`];

  if (
    !validKp(shoulder) ||
    !validKp(wrist)
  ) {
    return null;
  }

  return Math.atan2(
    wrist.x - shoulder.x,
    wrist.y - shoulder.y
  ) * 180 / Math.PI;
}

// =============================================
// VIDEO SEEKING
// =============================================

async function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    let timer;

    const cleanup = () => {
      clearTimeout(timer);

      video.removeEventListener(
        "seeked",
        done
      );

      video.removeEventListener(
        "error",
        failed
      );
    };

    const done = () => {
      if (
        video.readyState >= 2 &&
        !video.seeking
      ) {
        cleanup();
        resolve();
      }
    };

    const failed = () => {
      cleanup();
      reject(new Error("Video seek failed"));
    };

    timer = setTimeout(() => {
      cleanup();
      reject(new Error("Video seek timed out"));
    }, 3000);

    video.addEventListener("seeked", done);
    video.addEventListener("error", failed);

    try {
      if (
        Math.abs(video.currentTime - time) < 0.001 &&
        !video.seeking &&
        video.readyState >= 2
      ) {
        done();
      } else {
        video.currentTime = time;
      }
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

// =============================================
// SKELETON DRAWING
// =============================================

function drawSkeletonRearView(ctx, keypoints) {
  const by = kpMap(keypoints);

  const pairs = [
    ["left_shoulder", "right_shoulder"],
    ["left_hip", "right_hip"],
    ["left_shoulder", "left_hip"],
    ["right_shoulder", "right_hip"],
    ["left_hip", "left_knee"],
    ["left_knee", "left_ankle"],
    ["right_hip", "right_knee"],
    ["right_knee", "right_ankle"],
    ["right_shoulder", "right_elbow"],
    ["right_elbow", "right_wrist"],
    ["left_shoulder", "left_elbow"],
    ["left_elbow", "left_wrist"]
  ];

  ctx.save();

  ctx.lineWidth = 3;
  ctx.strokeStyle = "lime";
  ctx.fillStyle = "red";

  for (const kp of keypoints) {
    if (!validKp(kp)) continue;

    ctx.beginPath();
    ctx.arc(
      kp.x,
      kp.y,
      4,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  for (const [a, b] of pairs) {
    const p1 = by[a];
    const p2 = by[b];

    if (
      !validKp(p1) ||
      !validKp(p2)
    ) {
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  ctx.restore();
}

// =============================================
// BALL DRAWING
// =============================================

function drawBall(ctx, ball) {
  ctx.save();

  ctx.strokeStyle = "yellow";
  ctx.lineWidth = 3;

  ctx.strokeRect(
    ball.x,
    ball.y,
    ball.w,
    ball.h
  );

  ctx.restore();
}

function validBallPoints(path) {
  return (path || []).filter(point =>
    point &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y)
  );
}

// =============================================
// SEGMENTED TRAJECTORY DRAWING
// =============================================

function drawSegmentedPath(
  ctx,
  points,
  color = "cyan",
  width = 4,
  markers = true
) {
  if (points.length < 2) return false;

  ctx.save();

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.beginPath();

  ctx.moveTo(
    points[0].x,
    points[0].y
  );

  for (let i = 1; i < points.length; i++) {
    const point = points[i];

    if (point.connected === true) {
      ctx.lineTo(point.x, point.y);
    } else {
      ctx.moveTo(point.x, point.y);
    }
  }

  ctx.stroke();

  if (markers) {
    ctx.fillStyle = color;

    for (const point of points) {
      ctx.beginPath();

      ctx.arc(
        point.x,
        point.y,
         3,
         0,
        Math.PI * 2
      );

      ctx.fill();
    }
  }

  ctx.restore();

  return true;
}

// =============================================
// RELEASE MARKERS
// =============================================

function drawReleaseMarker(
  ctx,
   point,
  latest = true
) {
  if (
    !point ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y)
  ) {
    return;
  }

  ctx.save();

  ctx.strokeStyle = latest
    ? "orange"
    : "rgba(251,146,60,0.55)";

  ctx.lineWidth = latest ? 3 : 2;

  ctx.beginPath();

  ctx.arc(
    point.x,
    point.y,
    latest ? 8 : 5,
    0,
    Math.PI * 2
  );

  ctx.stroke();
  ctx.restore();
}

function drawBallTrajectory(
  ctx,
  ballPath,
  releaseInfo = null
) {
  const points = validBallPoints(ballPath);

  drawSegmentedPath(ctx, points);

  if (
    releaseInfo &&
    releaseInfo.ballConfirmed
  ) {
    drawReleaseMarker(ctx, releaseInfo);
  }
}

function resolveReleasePointForShot(shot) {
  if (
    !shot ||
    !shot.releaseConfirmed ||
    !Number.isFinite(shot.releaseWristX) ||
    !Number.isFinite(shot.releaseY)
  ) {
    return null;
  }

  return {
    x: shot.releaseWristX,
    y: shot.releaseY
  };
}

// =============================================
// REPLAY TRAJECTORY
// =============================================

function redrawShotTrajectory(
  ctx,
  shotOrIndex,
  options = {}
) {
  if (!ctx || !ctx.canvas) return false;

  const {
    clear = true,
    strokeStyle = "cyan",
    lineWidth = 4
  } = options;

  if (clear) {
    ctx.clearRect(
      0,
      0,
      ctx.canvas.width,
      ctx.canvas.height
    );
  }

  const shot =
    typeof shotOrIndex === "number"
      ? shotHistory[shotOrIndex]
      : shotOrIndex;

  if (
    !shot ||
    !Array.isArray(shot.ballTrack)
  ) {
    return false;
  }

  const points = validBallPoints(
    shot.ballTrack
  );

  const drawn = drawSegmentedPath(
    ctx,
    points,
    strokeStyle,
    lineWidth,
    true
  );

  drawReleaseMarker(
    ctx,
    resolveReleasePointForShot(shot)
  );

  return drawn;
}

// =============================================
// HISTORY TRAJECTORY OVERLAY
// =============================================

function redrawShotHistoryOverlay(
  ctx,
  shots = shotHistory,
  options = {}
) {
  if (!ctx || !ctx.canvas) return 0;

  const {
    clear = true,
    maxShots = 10,
    historyStrokeStyle =
      "rgba(148,163,184,0.55)",
    historyLineWidth = 2.5,
    latestStrokeStyle = "#00D4FF",
    latestLineWidth = 4,
    showReleaseMarkers = true
  } = options;

  if (clear) {
    ctx.clearRect(
      0,
      0,
      ctx.canvas.width,
      ctx.canvas.height
    );
  }

  const source = Array.isArray(shots)
    ? shots
    : shotHistory;

  const limit =
    Number.isFinite(maxShots) && maxShots > 0
      ? Math.floor(maxShots)
      : 10;

  const list = source.slice(-limit);

  let drawnCount = 0;

  list.forEach((shot, index) => {
    if (
      !shot ||
      !Array.isArray(shot.ballTrack)
    ) {
      return;
    }

    const latest =
      index === list.length - 1;

    const points = validBallPoints(
      shot.ballTrack
    );

    const drawn = drawSegmentedPath(
      ctx,
      points,
      latest
        ? latestStrokeStyle
        : historyStrokeStyle,
      latest
        ? latestLineWidth
        : historyLineWidth,
      latest
    );

    if (drawn) {
      drawnCount++;
    }

    if (showReleaseMarkers) {
      drawReleaseMarker(
        ctx,
        resolveReleasePointForShot(shot),
        latest
      );
    }
  });

  return drawnCount;
}

// =============================================
// SWING WINDOW
// =============================================

function extractSwingWindow(framesData) {
  const wristFrames = framesData
    .map((frame, index) => ({
      frame,
      index
    }))
    .filter(item => item.frame.wrist);

  if (wristFrames.length < 4) {
    return [];
  }

  const searchStart =
    wristFrames.length >= 10
      ? Math.floor(wristFrames.length * 0.15)
      : 0;

  let apex = wristFrames[searchStart];

  for (
    let i = searchStart + 1;
    i < wristFrames.length;
    i++
  ) {
    if (
      wristFrames[i].frame.wrist.y <
      apex.frame.wrist.y
    ) {
      apex = wristFrames[i];
    }
  }

  const start = Math.max(
    0,
    apex.index - 2
  );

  const end = Math.min(
    framesData.length,
    apex.index + 15
     );

  return framesData.slice(start, end);
}

// =============================================
// WRIST DELIVERY ESTIMATION
// =============================================

// Important:
// Motion blobs do not independently confirm
// the physical release of a bowling ball.

function detectReleasePoint(
  framesData,
  swingWindowFrames
) {
  const frames = (
    swingWindowFrames.length
      ? swingWindowFrames
       : framesData
  ).filter(frame => frame.wrist);

  if (frames.length < 3) return null;

  let apexIndex = 0;

  for (let i = 1; i < frames.length; i++) {
    if (
      frames[i].wrist.y <
      frames[apexIndex].wrist.y
    ) {
      apexIndex = i;
    }
  }

  const followingFrames = frames.slice(
    apexIndex + 1
  );

  if (!followingFrames.length) {
    return null;
  }

  const lowestFrames = [...followingFrames]
    .sort((a, b) =>
      b.wrist.y - a.wrist.y
    )
    .slice(0, 3);

  const x = medianOfNumbers(
    lowestFrames.map(frame =>
      frame.wrist.x
    )
  );

  return {
    x,
    y: lowestFrames[0].wrist.y,
    t: lowestFrames[0].t,
     ballConfirmed: false
  };
}

// =============================================
// BALL PATH QUALITY
// =============================================

function analyzeBallPath(path) {
  const points = validBallPoints(path);

  let longest = [];
  let segment = [];

  for (const point of points) {
    if (
      point.connected === true &&
      segment.length
    ) {
      segment.push(point);
    } else {
      if (segment.length > longest.length) {
        longest = segment;
      }

      segment = [point];
    }
  }

  if (segment.length > longest.length) {
    longest = segment;
  }

  if (longest.length < 5) {
    return "Ball path not clearly detected.";
  }

  return (
    "Motion trajectory detected; " +
    "bowling ball identity not verified."
  );
}

// =============================================
// MAIN VIDEO ANALYSIS
// =============================================

async function analyzeVideoRearView(
  video,
  canvas,
  ctx
) {
  if (
    typeof window.initPoseDetector !== "function" ||
    typeof window.estimatePoseKeypoints !== "function"
  ) {
    throw new Error(
      "poseTracker.js is not loaded"
    );
  }

  await window.initPoseDetector();

  if (
    typeof window.resetBallTrackerState === "function"
  ) {
    window.resetBallTrackerState();
  }

  const activeHand = getThrowingHand();

  const duration =
    Number.isFinite(video.duration) &&
    video.duration > 0
      ? video.duration
      : (
          Number.isFinite(video.__fallbackDuration) &&
          video.__fallbackDuration > 0
            ? video.__fallbackDuration
            : 6
         );

  const frameCount = 48;
  const step = duration / frameCount;

  const skeletonStabilizer = new
  SkeletonStabilizer();
  const wristFilter = new OneEuroFilter2D({
    minCutoff: 1.3,
    beta: 0.03,
    
  });

  const ballFilter = new OneEuroFilter2D({
    minCutoff: 1.0,
    beta: 0.06
  });

  const ankleXs = [];
  const shoulderHipOffsets = [];
  const shoulderAngles = [];
  const ballPath = [];
  const framesData = [];

  // Store stabilized skeleton frames for replay
  const skeletonFrames = [];

  const targetX = canvas.width / 2;

  const maxJumpPx = Math.max(
    40,
    canvas.width * 0.18
  );

  let previousAcceptedBall = null;
  let missingBallFrames = 0;
  let wristTracked = 0;
  let bodyTracked = 0;

  // Track individual body landmark detection //
  const landmarkTracking = {
    left_shoulder: 0,
    right_shoulder: 0,
    left_hip: 0,
    right_hip: 0,
    left_wrist: 0,
    right_wrist: 0
  };

  video.pause();

  for (let i = 0; i < frameCount; i++) {
    const t = Math.min(
      step * i,
      Math.max(0, duration - 0.05)
    );

    try {
      await seekVideo(video, t);
    } catch (error) {
      console.warn(
        "Skipping unreadable video frame:",
        i,
        error.message
      );

      continue;
    }

    // Clear only the previous processing frame.
    ctx.clearRect(
      0,
      0,
      canvas.width,
      canvas.height
    );

    ctx.drawImage(
      video,
      0,
      0,
      canvas.width,
      canvas.height
    );

    // Pose estimation uses the video frame.
    const keypoints =
      await window.estimatePoseKeypoints(
        canvas,
        { flipHorizontal: false }
      );

    // Capture the video frame before drawing
    // skeleton graphics.
    let ball = null;
    let frameTensor = null;

    try {
      if (
        typeof window.detectBall === "function"
      ) {
        frameTensor =
          tf.browser.fromPixels(canvas);

        const rawBall =
          await window.detectBall(frameTensor);

        ball = normalizeBallBox(rawBall);
      }
    } catch (error) {
      console.warn(
        "Ball motion detection failed:",
        error
      );
    } finally {
      if (frameTensor) {
        tf.dispose(frameTensor);
      }
    }

    const by = kpMap(keypoints);
    
    // Count successfully detected body landmarks
    for (const name of Object.keys(landmarkTracking)) {
      if (validKp(by[name])) {
        landmarkTracking[name]++;
      }
    }

    const ankle = by[
      getSlideAnkleName(activeHand)
    ];

    if (validKp(ankle)) {
      pushWithJumpGate(
        ankleXs,
        ankle.x,
        maxJumpPx
       );
    }

    const swingAngle = swingPlaneAngle(
      keypoints,
      activeHand
    );

    const lateral = lateralOffset(
      keypoints
    );

    const shoulderAngle =
      shoulderLineAngle(keypoints);

    if (lateral !== null) {
      pushWithJumpGate(
        shoulderHipOffsets,
        lateral,
        45
       );
    }

    if (shoulderAngle !== null) {
      pushWithJumpGate(
        shoulderAngles,
        shoulderAngle,
        35
      );
    }

    // =====================================
    // WRIST TRACKING
    // =====================================

    let wristPoint = null;

    const wrist = by[
      `${activeHand}_wrist`
    ];

    if (validKp(wrist)) {
      const smoothed =
        wristFilter.filter(
          wrist.x,
          wrist.y,
          t
        );

      wristPoint = {
        x: smoothed.x,
        y: smoothed.y,
        t,
        score: wrist.score
      };

      wristTracked++;
    } else {
      wristFilter.reset();
    }

    if (
      [
        by.left_shoulder,
        by.right_shoulder,
        by.left_hip,
        by.right_hip
      ].every(validKp)
    ) {
      bodyTracked++;
    }

    // =====================================
    // STABILIZED SKELETON TRACKING
    //======================================

    const stableKeypoints =
    skeletonStabilizer.stabilize(
      keypoints,
      t
    );

    // Save skeleton coordinates for replay
    skeletonFrames.push({
      t: t,
      keypoints: stableKeypoints.map(kp => ({
        name: kp.name,
        x: kp.x,
        y: kp.y,
        score: kp.score
      }))
    });

    // Draw stabilized skeleton
    drawSkeletonRearView(
       ctx,
       stableKeypoints
  );

    // =====================================
     // BALL MOTION TRACKING
    // =====================================

    let ballPoint = null;

    if (ball) {
      const gap = previousAcceptedBall
        ? t - previousAcceptedBall.t
        : Infinity;

      const distance = previousAcceptedBall
        ? Math.hypot(
            ball.cx - previousAcceptedBall.rawX,
            ball.cy - previousAcceptedBall.rawY
          )
        : 0;

      const connected =
        previousAcceptedBall !== null &&
        missingBallFrames === 0 &&
         gap > 0 &&
        gap <= MAX_TRACK_GAP &&
        distance <= maxJumpPx * 1.4;

      if (!connected) {
        ballFilter.reset();
      }

      const smoothedBall =
        ballFilter.filter(
          ball.cx,
          ball.cy,
          t
        );

      ballPoint = {
        x: smoothedBall.x,
        y: smoothedBall.y,
        rawX: ball.cx,
        rawY: ball.cy,
         t,
        connected
      };

    ballPath.push(ballPoint);

    // Record ball position for speed calculations
    if (typeof window.recordBallPoint === "function") {
      window.recordBallPoint(
        ballPoint.x,
        ballPoint.y,
        t
      );
    }

    previousAcceptedBall = ballPoint;
    missingBallFrame = 0;


      drawBall(ctx, ball);
    } else {
      missingBallFrames++;
      ballFilter.reset();
    }

    framesData.push({
      index: i,
      t,
      wrist: wristPoint,
      ball: ballPoint,
      swingAngle
    });
  }

  video.pause();

  // =====================================
  // SWING ANALYSIS
  // =====================================

  const swingWindow =
    extractSwingWindow(framesData);

  const windowAngles = swingWindow
    .map(frame => frame.swingAngle)
    .filter(Number.isFinite);

  const allAngles = framesData
    .map(frame => frame.swingAngle)
    .filter(Number.isFinite);

  const activeAngles =
    windowAngles.length >= 4
     ? windowAngles
      : allAngles;

  // This is a wrist delivery estimate,
  // not verified bowling ball release.
  const releaseInfo = detectReleasePoint(
    framesData,
    swingWindow
  );

  // Draw only connected trajectory segments.
  drawBallTrajectory(
    ctx,
    ballPath,
    releaseInfo
  );

  // =====================================
  // RESULTS
  // =====================================

  const trackingCoverage =
    framesData.length
      ? bodyTracked / framesData.length
      : 0;
  
  console.log("BOWLING TRACKING DIAGNOSTICS", {
    requestedFrames: frameCount,
    processedFrames: framesData.length,
    bodyTrackedFrames: bodyTracked,
    wristTrackedFrames: wristTracked,
    bodyCoveragePercent: Math.round(trackingCoverage * 100),
    landmarkTracking: landmarkTracking,
    landmarkCoveragePercent: Object.fromEntries(
      Object.entries(landmarkTracking).map(([name,
  count]) => [
         name,
         framesData.length
          ? Math.round((count / framesData.length) * 100)
          : 0
       ])
    )
  });

  const wristCoverage =
    framesData.length
      ? wristTracked / framesData.length
      : 0;

  const metrics = {
    throwingHand: activeHand,

    drift: computeFootDrift(ankleXs),

    swingAvg: average(activeAngles),

    swingVariability:
      calculateSwingVariability(activeAngles),

    offsetAvg:
      average(shoulderHipOffsets),

    shoulderAvg:
      average(shoulderAngles),

    releaseWristX: releaseInfo
      ? releaseInfo.x
      : null,

    releaseTime: releaseInfo
      ? releaseInfo.t
      : null,

    targetX,

    ballPathText:
      analyzeBallPath(ballPath),

    trackingCoverage,

    wristCoverage,

     releaseConfirmed: false
  };

  // =====================================
  // SAVE SHOT HISTORY
  // =====================================

  const shot = {
    ...metrics,

    id: Date.now(),

    timestamp:
      new Date().toLocaleTimeString(),

    releaseY: releaseInfo
      ? releaseInfo.y
      : null,

    ballTrack: ballPath.slice(),
  
    // Skeleton replay data
    skeletonFrames: skeletonFrames,

    // Original analysis dimensions
    skeletonWidth: canvas.width,
    skeletonHeight: canvas.height
  };

  shotHistory.push(shot);

  if (shotHistory.length > 50) {
    shotHistory.shift();
  }

  console.log(
    "Shot History:",
    shotHistory
  );

  return metrics;
}

// =============================================
// COACHING FEEDBACK
// =============================================

function generateFeedbackRearView(metrics) {
  const report = [
    "BOWLING COACH REPORT",
    "==============================",
    ""
  ];

  const measurementCount = [
    metrics.swingAvg,
    metrics.shoulderAvg,
    metrics.offsetAvg
  ].filter(Number.isFinite).length;

  const reliable =
    Number.isFinite(metrics.trackingCoverage) &&
    metrics.trackingCoverage >= 0.6 &&
    measurementCount >= 2;

  report.push("OVERALL ASSESSMENT");

  if (!reliable) {
    report.push(
      "Insufficient reliable body tracking " +
      "for technique assessment. Record " +
      "the full bowler with a stationary camera."
    );
  } else {
    report.push(
      "Body measurements recorded. Review " +
      "the video alongside these preliminary " +
      "observations. Camera perspective can " +
      "affect measurements."
    );
  }

  report.push("");
  report.push("TRACKING QUALITY");

  report.push(
    "Body tracking coverage: " +
    (
      Number.isFinite(metrics.trackingCoverage)
        ? Math.round(
            metrics.trackingCoverage * 100
          ) + "%"
        : "Unavailable"
    )
  );

  report.push(
    "Throwing wrist coverage: " +
    (
      Number.isFinite(metrics.wristCoverage)
        ? Math.round(
            metrics.wristCoverage * 100
          ) + "%"
        : "Unavailable"
    )
  );

   report.push("");
  report.push("OBSERVATIONS");

  if (reliable) {
    if (Number.isFinite(metrics.swingAvg)) {
      report.push(
        "Average wrist-to-shoulder image angle: " +
        metrics.swingAvg.toFixed(1) +
        " degrees."
      );
    }

    if (Number.isFinite(metrics.shoulderAvg)) {
      report.push(
        "Average shoulder-line image angle: " +
        metrics.shoulderAvg.toFixed(1) +
        " degrees."
      );
    }

    if (Number.isFinite(metrics.offsetAvg)) {
      report.push(
        "Average shoulder-to-hip lateral offset: " +
        metrics.offsetAvg.toFixed(1) +
        "% of shoulder width."
      );
    }

    if (Number.isFinite(metrics.drift)) {
      report.push(
        "Observed slide-ankle horizontal displacement: " +
        metrics.drift.toFixed(1) +
        " pixels. This does not independently " +
        "establish lane drift."
      );
    }
  } else {
    report.push(
      "Technique observations withheld because " +
      "tracking coverage is insufficient."
    );
  }

  report.push("");
  report.push("BALL AND RELEASE");

  report.push(
    metrics.ballPathText ||
    "Ball path not clearly detected."
  );

  report.push(
    "Ball release is not confirmed by this " +
    "motion-only tracker. Wrist delivery " +
    "estimates must not be interpreted as " +
    "actual bowling-ball release coordinates."
  );

  report.push("");
  report.push("NEXT PRACTICE FOCUS");

  report.push(
    "Use a stable rear camera angle and keep " +
    "the full bowler and bowling ball visible. " +
    "Compare repeated shots only after " +
    "verifying tracking."
  );

  return report.join("\n");
}

// =============================================
// SKELETON REPLAY ENGINE
// =============================================

function redrawShotSkeleton(
  ctx,
  shotOrIndex,
  videoTime,
  options = {}
) {

  if (!ctx || !ctx.canvas) {
    return false;
  }

  const {
    clear = true
  } = options;

  const shot =
    typeof shotOrIndex === "number"
      ? shotHistory[shotOrIndex]
      : shotOrIndex;

  if (
    !shot ||
    !Array.isArray(shot.skeletonFrames) ||
    !shot.skeletonFrames.length
  ) {
    return false;
  }

  if (!Number.isFinite(videoTime)) {
    return false;
  }

  const sourceWidth = shot.skeletonWidth;
  const sourceHeight = shot.skeletonHeight;

  if (
    !Number.isFinite(sourceWidth) ||
    !Number.isFinite(sourceHeight) ||
    sourceWidth <= 0 ||
    sourceHeight <= 0
  ) {
    return false;
  }

  // Find skeleton frame closest to video time

  let closestFrame = null;
  let closestDifference = Infinity;

  for ( const frame of shot.skeletonFrames) {

    if (
      !frame ||
      !Array.isArray(frame.keypoints) ||
      !Number.isFinite(frame.keypoints)
      
    ) {
      continue;
    }

    const difference = Math.abs(
      frame.t - videoTime
    );

    if (difference < closestDifference) {
      closestDifference = difference;
      closestFrame = frame;
    }
  }

  if (!closestFrame) {
    return false;
  }

  // Avoid displaying a skeleton too far
  // from its recorded video timestamp.

  if (closestDifference > 0.15) {
    if (clear) {
      ctx.clearRect(
        0,
        0,
        ctx.canvas.width,
        ctx.canvas.height
      );
    }

    return false;

  }

  if (clear) {
    ctx.clearRect(
      0,
      0,
      ctx.canvas.width,
      ctx.canvas.height
    );
  }

  // Scale skeleton to replay canvas

  const scaleX =
    ctx.canvas.width / sourceWidth;

  const scaleY =
    ctx.canvas.height / sourceHeight;

  const scaleKeypoints =
    closestFrame.keypoints.map(kp => ({
      ...kp,
      x: kp.x * scaleX,
      y: kp.y * scaleY
    }));


  // Draw the recorded skeleton
  
  drawSkeletonRearView(
    ctx,
    scaledKeypoints
  );

  return true;
}

// =============================================
// GLOBAL EXPORTS
// =============================================

window.analyzeVideoRearView =
  analyzeVideoRearView;

window.generateFeedbackRearView =
  generateFeedbackRearView;

window.drawBallTrajectory =
  drawBallTrajectory;

window.redrawShotTrajectory =
  redrawShotTrajectory;

window.redrawShotHistoryOverlay =
  redrawShotHistoryOverlay;

// =================================================
// SKELETON REPLAY GLOBAL EXPORT
// =================================================

window.redrawShotSkeleton =
  redrawShotSkeleton;


// =================================================
// ADDITIONAL ANALYSIS EXPORTS
// =================================================

window.drawSkeletonRearView =
  drawSkeletonRearView;

window.drawReleaseMarker =
  drawReleaseMarker;

window.analyzeBallPath =
  analyzeBallPath;

window.detectReleasePoint =
  detectReleasePoint;

window.extractSwingWindow =
  extractSwingWindow;

window.bowlingAnalysisEngineReady = true;

console.log(
  "Bowling Performance Pro: Rear-view analysis engine loaded."
);


// =============================================
// END OF ANALYSIS.JS
// =============================================

