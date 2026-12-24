window.__bowlingPoseDetector = window.__bowlingPoseDetector ?? null;

const shotHistory = [];
window.shotHistory = shotHistory;

// Bowling hand selection ("right" or "left")
let throwingHand = window.throwingHand === "left" ? "left" : "right";
window.throwingHand = throwingHand;

function setThrowingHand(hand) {
  throwingHand = hand === "left" ? "left" : "right";
  window.throwingHand = throwingHand;
  return throwingHand;
}

function getThrowingHand() {
  if (window.throwingHand === "left" || window.throwingHand === "right") {
    throwingHand = window.throwingHand;
  }
  return throwingHand;
}

window.setThrowingHand = setThrowingHand;
window.getThrowingHand = getThrowingHand;

const MIN_KP_SCORE = 0.5;

/**
 * 1D One Euro filter for low-latency smoothing of noisy signals.
 * - minCutoff: lower = smoother when slow (reduces jitter)
 * - beta: higher = less lag during fast motion (downswing, release, ball roll)
 * - dCutoff: cutoff for derivative (velocity) smoothing
 */
class OneEuroFilter1D {
  constructor({ minCutoff = 1.2, beta = 0.04, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  static alpha(cutoff, dt) {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    return 1.0 / (1.0 + tau / Math.max(1e-5, dt));
  }

  filter(x, t) {
    if (!Number.isFinite(x) || !Number.isFinite(t)) {
      return this.xPrev;
    }

    if (this.xPrev === null || this.tPrev === null) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = t;
      return x;
    }

    const dt = t - this.tPrev;
    // If timestamps go backward or have a large gap, reset filter state
    if (dt <= 0 || dt > 0.5) {
      this.xPrev = x;
      this.dxPrev = 0;
      this.tPrev = t;
      return x;
    }

    const dx = (x - this.xPrev) / dt;
    const aDeriv = OneEuroFilter1D.alpha(this.dCutoff, dt);
    const dxHat = aDeriv * dx + (1 - aDeriv) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = OneEuroFilter1D.alpha(cutoff, dt);
    const xHat = a * x + (1 - a) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = t;

    return xHat;
  }
}

class OneEuroFilter2D {
  constructor(opts = {}) {
    this.fx = new OneEuroFilter1D(opts);
    this.fy = new OneEuroFilter1D(opts);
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

async function initPoseDetector(options = {}) {
  if (typeof window.initPoseDetector === "function" && window.initPoseDetector !== initPoseDetector) {
    window.__bowlingPoseDetector = await window.initPoseDetector(options);
    return window.__bowlingPoseDetector;
  }
  if (window.__bowlingPoseDetector) return window.__bowlingPoseDetector;
  window.__bowlingPoseDetector = await poseDetection.createDetector(
    poseDetection.SupportedModels.MoveNet,
    { modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING }
  );
  return window.__bowlingPoseDetector;
}

async function estimateFrameKeypoints(source, options = {}) {
  if (typeof window.estimatePoseKeypoints === "function") {
    return window.estimatePoseKeypoints(source, options);
  }
  const detector = await initPoseDetector(options);
  const poses = await detector.estimatePoses(source, {
    flipHorizontal: Boolean(options.flipHorizontal)
  });
  return poses && poses[0] && Array.isArray(poses[0].keypoints)
    ? poses[0].keypoints
    : [];
}

function getSlideAnkleName(hand) {
  return hand === "left" ? "right_ankle" : "left_ankle";
}

function normalizeBallBox(ball) {
  if (!ball || !Number.isFinite(ball.x) || !Number.isFinite(ball.y)) {
    return null;
  }
  const w = Number.isFinite(ball.w) && ball.w > 0 ? ball.w : 24;
  const h = Number.isFinite(ball.h) && ball.h > 0 ? ball.h : 24;
  // If center coordinates aren't explicitly provided, treat (x, y) as top-left
  // and compute center; if ball.isCenter is true, derive top-left.
  if (ball.isCenter) {
    return {
      x: ball.x - w / 2,
      y: ball.y - h / 2,
      w,
      h,
      cx: ball.x,
      cy: ball.y
    };
  }
  return {
    x: ball.x,
    y: ball.y,
    w,
    h,
    cx: ball.x + w / 2,
    cy: ball.y + h / 2
  };
}

function pushWithJumpGate(arr, value, maxDelta) {
  if (!Number.isFinite(value)) return;
  if (!arr.length) {
    arr.push(value);
    return;
  }
  const prev = arr[arr.length - 1];
  if (Math.abs(value - prev) <= maxDelta) {
    arr.push(value);
  }
}

function medianOfNumbers(values) {
  if (!values || !values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

async function analyzeVideoRearView(video, canvas, ctx) {
  await initPoseDetector();

  if (typeof window.resetBallTrackerState === "function") {
    window.resetBallTrackerState();
  }

  const activeHand = getThrowingHand();
  const frameCount = 48;
  const duration =
  Number.isFinite(video.duration) && video.duration > 0
    ? video.duration
    : (Number.isFinite(video.__fallbackDuration) && video.__fallbackDuration > 0
        ? video.__fallbackDuration
        : 6);
  const step = duration / frameCount;

  const slideAnkleName = getSlideAnkleName(activeHand);
  const wristName = `${activeHand}_wrist`;

  // Separate One Euro filters for wrist and ball
  const wristFilter = new OneEuroFilter2D({
    minCutoff: 1.3,
    beta: 0.05,
    dCutoff: 1.0
  });
  const ballFilter = new OneEuroFilter2D({
    minCutoff: 1.0,
    beta: 0.06,
    dCutoff: 1.0
  });

  const ankleXs = [];
  const shoulderHipOffsets = [];
  const shoulderAngles = [];
  const ballPath = [];

  // Per-frame records so we can slice the swing window and detect release cleanly
  const framesData = [];

  const targetX = canvas.width / 2;
  const maxJumpPx = Math.max(40, canvas.width * 0.18);

  await video.pause();

  for (let i = 0; i < frameCount; i++) {
    const t = Math.min(step * i, Math.max(0, duration - 0.05));
    await seekVideo(video, t);

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const kps = await estimateFrameKeypoints(canvas, { flipHorizontal: false });

    // Capture the original video frame before drawing skeleton
    const frameTensor = tf.browser.fromPixels(canvas);

    let ball = null;
    if (window.detectBall) {
      try {
        const rawBall = await window.detectBall(frameTensor);
        ball = normalizeBallBox(rawBall);
      } catch (e) {
        console.warn("Ball detection disabled:", e);
      }
    }

    tf.dispose(frameTensor);

    let wristPoint = null;
    let swingAngle = null;

    if (kps && kps.length > 0) {
      drawSkeletonRearView(ctx, kps);

      const by = {};
      kps.forEach(k => {
        by[k.name] = k;
      });

      const ankle = by[slideAnkleName];
      if (ankle && ankle.score >= MIN_KP_SCORE) {
        pushWithJumpGate(ankleXs, ankle.x, maxJumpPx);
      }

      swingAngle = swingPlaneAngle(kps, activeHand);

      const offset = lateralOffset(kps);
      if (offset != null) {
        pushWithJumpGate(shoulderHipOffsets, offset, 45);
      }

      const shoulderAngle = shoulderLineAngle(kps);
      if (shoulderAngle != null) {
        pushWithJumpGate(shoulderAngles, shoulderAngle, 35);
      }

      const wrist = by[wristName];
      if (wrist && wrist.score >= MIN_KP_SCORE) {
        const smoothedWrist = wristFilter.filter(wrist.x, wrist.y, t);
        wristPoint = {
          x: smoothedWrist.x,
          y: smoothedWrist.y,
          rawX: wrist.x,
          rawY: wrist.y,
          score: wrist.score,
          t
        };
      } else {
        wristFilter.reset();
      }
    } else {
      wristFilter.reset();
    }

    let ballPoint = null;
    if (ball) {
      const prevBall = ballPath.length ? ballPath[ballPath.length - 1] : null;
      const distOk =
        !prevBall ||
        Math.hypot(ball.cx - prevBall.x, ball.cy - prevBall.y) <= maxJumpPx * 1.4;

      if (distOk) {
        const smoothedBall = ballFilter.filter(ball.cx, ball.cy, t);
        ballPoint = {
          x: smoothedBall.x,
          y: smoothedBall.y,
          rawX: ball.cx,
          rawY: ball.cy,
          t
        };
        ballPath.push(ballPoint);
      } else {
        ballFilter.reset();
      }
      drawBall(ctx, ball);
    } else {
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

  // Slice the active swing window around backswing apex -> delivery/release
  const swingWindowFrames = extractSwingWindow(framesData);
  const windowSwingAngles = swingWindowFrames
    .map(f => f.swingAngle)
    .filter(a => Number.isFinite(a));

  // Fallback to all valid swing angles if the swing window is too sparse
  const allSwingAngles = framesData
    .map(f => f.swingAngle)
    .filter(a => Number.isFinite(a));
  const activeSwingAngles =
    windowSwingAngles.length >= 4 ? windowSwingAngles : allSwingAngles;

  const releaseInfo = detectReleasePoint(
    framesData,
    swingWindowFrames,
    targetX,
    canvas.width
  );
  const releaseWristX = releaseInfo ? releaseInfo.x : null;

  // Draw smoothed ball trajectory after tracking completes
  drawBallTrajectory(ctx, ballPath, releaseInfo);

  const drift = computeFootDrift(ankleXs);
  const swingAvg = average(activeSwingAngles);
  const swingVariability = calculateSwingVariability(activeSwingAngles);
  const offsetAvg = average(shoulderHipOffsets);
  const shoulderAvg = average(shoulderAngles);
  const ballPathText = analyzeBallPath(ballPath, canvas.width);

  const shot = {
    id: Date.now(),
    timestamp: new Date().toLocaleTimeString(),
    throwingHand: activeHand,
    drift,
    swingAvg,
    swingVariability,
    offsetAvg,
    shoulderAvg,
    releaseWristX,
    releaseY: releaseInfo ? releaseInfo.y : null,
    releaseTime: releaseInfo ? releaseInfo.t : null,
    targetX,
    ballPathText,
    ballTrack: [...ballPath]
  };

  shotHistory.push(shot);

  if (shotHistory.length > 50) {
    shotHistory.shift();
  }

  console.log("Shot History:", shotHistory);

  return {
    throwingHand: activeHand,
    drift,
    swingAvg,
    swingVariability,
    offsetAvg,
    shoulderAvg,
    releaseWristX,
    releaseTime: releaseInfo ? releaseInfo.t : null,
    targetX,
    ballPathText
  };
}

/**
 * Finds the backswing apex (smallest wrist Y = highest point in frame),
 * skipping the initial stance/setup portion when enough frames exist,
 * and slices a wider window covering downswing through release.
 */
function extractSwingWindow(framesData) {
  const wristFrames = framesData
    .map((f, idx) => ({ f, idx }))
    .filter(({ f }) => f.wrist != null);

  if (wristFrames.length < 4) return [];

  const minSearchIdx =
    wristFrames.length >= 10 ? Math.floor(wristFrames.length * 0.15) : 0;

  // Backswing top has the smallest y (highest in image)
  let apexEntry = wristFrames[minSearchIdx];
  for (let i = minSearchIdx + 1; i < wristFrames.length; i++) {
    if (wristFrames[i].f.wrist.y < apexEntry.f.wrist.y) {
      apexEntry = wristFrames[i];
    }
  }

  // Include 2 frames leading into apex and up to 14 frames after apex
  // so downswing and release are rarely clipped at 48-frame sampling
  const startIdx = Math.max(0, apexEntry.idx - 2);
  const endIdx = Math.min(framesData.length - 1, apexEntry.idx + 14);

  return framesData.slice(startIdx, endIdx + 1);
}

/**
 * Detects release after backswing apex by gating ball-to-wrist proximity
 * and separation growth so distant ball detections cannot hijack release.
 */
function detectReleasePoint(
  framesData,
  swingWindowFrames,
  targetX,
  frameWidth = 640
) {
  const candidates = swingWindowFrames.length ? swingWindowFrames : framesData;
  const validWrist = candidates.filter(f => f.wrist != null);

  if (!validWrist.length) return null;

  // Find index of highest wrist position (smallest y) within candidates
  let apexPos = 0;
  for (let i = 1; i < validWrist.length; i++) {
    if (validWrist[i].wrist.y < validWrist[apexPos].wrist.y) {
      apexPos = i;
    }
  }

  const maxReleaseDistPx = Math.max(60, frameWidth * 0.32);

  let bestScore = -Infinity;
  let bestFrame = null;

  for (let i = apexPos + 1; i < validWrist.length; i++) {
    const curr = validWrist[i];
    const prev = validWrist[i - 1];
    const dt = Math.max(0.001, curr.t - prev.t);
    const wristSpeed =
      Math.hypot(curr.wrist.x - prev.wrist.x, curr.wrist.y - prev.wrist.y) / dt;

    let separationBonus = 0;
    if (curr.ball) {
      const currDist = Math.hypot(
        curr.ball.x - curr.wrist.x,
        curr.ball.y - curr.wrist.y
      );
      if (currDist <= maxReleaseDistPx) {
        const prevDist = prev.ball
          ? Math.hypot(prev.ball.x - prev.wrist.x, prev.ball.y - prev.wrist.y)
          : currDist;
        const deltaDist = Math.max(0, currDist - prevDist);
        // Reward ball beginning to separate while still within release proximity
        separationBonus = deltaDist * 1.8 + (maxReleaseDistPx - currDist) * 0.25;
      }
    }

    // Favor lower wrist position (larger y) + gated ball separation + wrist speed
    const score = curr.wrist.y * 0.4 + wristSpeed * 0.05 + separationBonus;
    if (score > bestScore) {
      bestScore = score;
      bestFrame = curr;
    }
  }

  if (bestFrame) {
    return { x: bestFrame.wrist.x, y: bestFrame.wrist.y, t: bestFrame.t };
  }

  // Fallback: median X of the lowest 3 wrist frames near delivery
  const sortedByLowY = [...validWrist].sort((a, b) => b.wrist.y - a.wrist.y);
  const topLow = sortedByLowY.slice(0, Math.min(3, sortedByLowY.length));
  const xs = topLow.map(item => item.wrist.x);
  const medianX = medianOfNumbers(xs);

  return {
    x: medianX,
    y: topLow[0].wrist.y,
    t: topLow[0].t,
    fallbackTargetX: targetX
  };
}

function resolveReleasePointForShot(shot, validPoints) {
  if (!shot || !Number.isFinite(shot.releaseWristX)) return null;
  if (Number.isFinite(shot.releaseY)) {
    return { x: shot.releaseWristX, y: shot.releaseY };
  }
  if (Number.isFinite(shot.releaseTime) && validPoints && validPoints.length) {
    const closest = validPoints.reduce((best, pt) => {
      if (!Number.isFinite(pt.t)) return best;
      if (!best || !Number.isFinite(best.t)) return pt;
      return Math.abs(pt.t - shot.releaseTime) < Math.abs(best.t - shot.releaseTime)
        ? pt
        : best;
    }, null);
    if (closest) {
      return { x: shot.releaseWristX, y: closest.y };
    }
  }
  return null;
}

/**
 * Redraws a saved shot's smoothed ball trajectory from window.shotHistory.
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object|number} shotOrIndex - A shot object from shotHistory or its index
 * @param {Object} [options]
 * @param {boolean} [options.clear=true] - Clear canvas before drawing
 * @param {string} [options.strokeStyle="cyan"] - Trajectory line color
 * @param {number} [options.lineWidth=4] - Trajectory line width
 */
function redrawShotTrajectory(ctx, shotOrIndex, options = {}) {
  if (!ctx || !ctx.canvas) return false;

  const {
    clear = true,
    strokeStyle = "cyan",
    lineWidth = 4
  } = options;

  const shot =
    typeof shotOrIndex === "number" ? shotHistory[shotOrIndex] : shotOrIndex;

  if (clear) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  if (!shot || !Array.isArray(shot.ballTrack)) return false;

  const validPoints = shot.ballTrack.filter(
    p => p && Number.isFinite(p.x) && Number.isFinite(p.y)
  );
  if (validPoints.length < 2) return false;

  const releasePoint = resolveReleasePointForShot(shot, validPoints);

  ctx.save();
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = strokeStyle;

  ctx.beginPath();
  ctx.moveTo(validPoints[0].x, validPoints[0].y);
  for (let i = 1; i < validPoints.length; i++) {
    ctx.lineTo(validPoints[i].x, validPoints[i].y);
  }
  ctx.stroke();

  ctx.fillStyle = strokeStyle;
  for (let i = 0; i < validPoints.length; i++) {
    const pt = validPoints[i];
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  if (
    releasePoint &&
    Number.isFinite(releasePoint.x) &&
    Number.isFinite(releasePoint.y)
  ) {
    ctx.strokeStyle = "orange";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(releasePoint.x, releasePoint.y, 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
  return true;
}

/**
 * Redraws multiple past shot trajectories together on one canvas so you can
 * compare consistency and drift across shots at a glance.
 */
function redrawShotHistoryOverlay(ctx, shots = shotHistory, options = {}) {
  if (!ctx || !ctx.canvas) return 0;

  const {
    clear = true,
    maxShots = 10,
    historyStrokeStyle = "rgba(148, 163, 184, 0.55)",
    historyLineWidth = 2.5,
    latestStrokeStyle = "#00D4FF",
    latestLineWidth = 4,
    showReleaseMarkers = true
  } = options;

  if (clear) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }

  const list = Array.isArray(shots) ? shots : shotHistory;
  if (!list.length) return 0;

  const limit = Number.isFinite(maxShots) && maxShots > 0 ? Math.floor(maxShots) : list.length;
  const visibleShots = list.slice(-limit);
  let drawnCount = 0;

  for (let idx = 0; idx < visibleShots.length; idx++) {
    const shot = visibleShots[idx];
    if (!shot || !Array.isArray(shot.ballTrack)) continue;

    const validPoints = shot.ballTrack.filter(
      p => p && Number.isFinite(p.x) && Number.isFinite(p.y)
    );
    if (validPoints.length < 2) continue;

    const isLatest = idx === visibleShots.length - 1;
    const strokeStyle = isLatest ? latestStrokeStyle : historyStrokeStyle;
    const lineWidth = isLatest ? latestLineWidth : historyLineWidth;

    ctx.save();
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.strokeStyle = strokeStyle;

    ctx.beginPath();
    ctx.moveTo(validPoints[0].x, validPoints[0].y);
    for (let i = 1; i < validPoints.length; i++) {
      ctx.lineTo(validPoints[i].x, validPoints[i].y);
    }
    ctx.stroke();

    if (isLatest) {
      ctx.fillStyle = strokeStyle;
      for (let i = 0; i < validPoints.length; i++) {
        const pt = validPoints[i];
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (showReleaseMarkers) {
      const releasePoint = resolveReleasePointForShot(shot, validPoints);
      if (
        releasePoint &&
        Number.isFinite(releasePoint.x) &&
        Number.isFinite(releasePoint.y)
      ) {
        ctx.strokeStyle = isLatest ? "orange" : "rgba(251, 146, 60, 0.55)";
        ctx.lineWidth = isLatest ? 3 : 2;
        ctx.beginPath();
        ctx.arc(releasePoint.x, releasePoint.y, isLatest ? 8 : 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
    drawnCount++;
  }

  return drawnCount;
}

window.redrawShotTrajectory = redrawShotTrajectory;
window.redrawShotHistoryOverlay = redrawShotHistoryOverlay;

// --- helpers ---

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    let timeout;

    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("error", onError);
    };

    const finish = () => {
      cleanup();
      resolve();
    };

    const onSeeked = () => {
      if (video.readyState >= 2) {
        finish();
      }
    };

    const onLoaded = () => {
      if (!video.seeking && video.readyState >= 2) {
        finish();
      }
    };

    const onError = () => {
      cleanup();
      resolve();
    };

    timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, 1000);

    video.addEventListener("seeked", onSeeked);
    video.addEventListener("loadeddata", onLoaded);
    video.addEventListener("error", onError);

    if (
      Math.abs(video.currentTime - time) < 0.001 &&
      !video.seeking &&
      video.readyState >= 2
    ) {
      finish();
      return;
    }

    if (Math.abs(video.currentTime - time) >= 0.001) {
      video.currentTime = time;
    }
  });
}

function drawSkeletonRearView(ctx, keypoints) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  ctx.lineWidth = 3;
  ctx.strokeStyle = "lime";
  ctx.fillStyle = "red";

  keypoints.forEach(kp => {
    if (kp.score < MIN_KP_SCORE) return;
    ctx.beginPath();
    ctx.arc(kp.x, kp.y, 4, 0, Math.PI * 2);
    ctx.fill();
  });

  const by = {};
  keypoints.forEach(k => {
    by[k.name] = k;
  });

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

  pairs.forEach(([a, b]) => {
    const p1 = by[a];
    const p2 = by[b];
    if (!p1 || !p2 || p1.score < MIN_KP_SCORE || p2.score < MIN_KP_SCORE) return;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  });
}

function drawBall(ctx, ball) {
  ctx.strokeStyle = "yellow";
  ctx.lineWidth = 3;
  ctx.strokeRect(ball.x, ball.y, ball.w, ball.h);
}

function drawBallTrajectory(ctx, ballPath, releaseInfo = null) {
  const validPoints = (ballPath || []).filter(
    p => p && Number.isFinite(p.x) && Number.isFinite(p.y)
  );
  if (validPoints.length < 2) return;

  ctx.save();
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = "cyan";

  ctx.beginPath();
  ctx.moveTo(validPoints[0].x, validPoints[0].y);
  for (let i = 1; i < validPoints.length; i++) {
    ctx.lineTo(validPoints[i].x, validPoints[i].y);
  }
  ctx.stroke();

  // Draw subtle smoothed center markers along the trajectory
  ctx.fillStyle = "cyan";
  for (let i = 0; i < validPoints.length; i++) {
    const pt = validPoints[i];
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Highlight detected release point if available
  if (
    releaseInfo &&
    Number.isFinite(releaseInfo.x) &&
    Number.isFinite(releaseInfo.y)
  ) {
    ctx.strokeStyle = "orange";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(releaseInfo.x, releaseInfo.y, 8, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function lateralOffset(keypoints) {
  const by = {};
  keypoints.forEach(k => {
    by[k.name] = k;
  });

  const ls = by["left_shoulder"];
  const rs = by["right_shoulder"];
  const lh = by["left_hip"];
  const rh = by["right_hip"];

  if (
    !ls || !rs || !lh || !rh ||
    ls.score < MIN_KP_SCORE ||
    rs.score < MIN_KP_SCORE ||
    lh.score < MIN_KP_SCORE ||
    rh.score < MIN_KP_SCORE
  ) {
    return null;
  }

  const shoulderCenter = (ls.x + rs.x) / 2;
  const hipCenter = (lh.x + rh.x) / 2;
  const shoulderWidth = Math.abs(rs.x - ls.x);

  if (shoulderWidth < 1) return null;

  return ((shoulderCenter - hipCenter) / shoulderWidth) * 100;
}

function shoulderLineAngle(keypoints) {
  const by = {};
  keypoints.forEach(k => {
    by[k.name] = k;
  });

  const ls = by["left_shoulder"];
  const rs = by["right_shoulder"];

  if (!ls || !rs || ls.score < MIN_KP_SCORE || rs.score < MIN_KP_SCORE) {
    return null;
  }

  const dx = rs.x - ls.x;
  const dy = rs.y - ls.y;

  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

function swingPlaneAngle(keypoints, hand = getThrowingHand()) {
  const activeHand = hand === "left" ? "left" : "right";
  const by = {};
  keypoints.forEach(k => {
    by[k.name] = k;
  });

  const shoulder = by[`${activeHand}_shoulder`];
  const wrist = by[`${activeHand}_wrist`];

  if (
    !shoulder ||
    !wrist ||
    shoulder.score < MIN_KP_SCORE ||
    wrist.score < MIN_KP_SCORE
  ) {
    return null;
  }

  const dx = wrist.x - shoulder.x;
  const dy = wrist.y - shoulder.y;

  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

function computeFootDrift(ankleXs) {
  if (!ankleXs || ankleXs.length < 5) return null;
  const start = ankleXs[0];
  const end = ankleXs[ankleXs.length - 1];
  return end - start;
}

function average(arr) {
  if (!arr || !arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function calculateSwingVariability(angles) {
  if (!angles || angles.length < 5) {
    return null;
  }

  const avg = average(angles);
  const squaredDifferences = angles.map(angle => Math.pow(angle - avg, 2));
  const variance = average(squaredDifferences);

  return Math.sqrt(variance);
}

function analyzeBallPath(path, frameWidth = 640) {
  if (!path || path.length < 5) return "Ball path not clearly detected.";

  const sampleCount = Math.min(3, Math.floor(path.length / 2));
  const startSlice = path.slice(0, sampleCount).map(p => p.x);
  const endSlice = path.slice(path.length - sampleCount).map(p => p.x);

  const startMedian = medianOfNumbers(startSlice);
  const endMedian = medianOfNumbers(endSlice);

  if (startMedian == null || endMedian == null) {
    return "Ball path not clearly detected.";
  }

  const diff = endMedian - startMedian;
  const driftThreshold = Math.max(18, frameWidth * 0.04);

  if (diff > driftThreshold) return "Ball path drifting left (pulling the ball).";
  if (diff < -driftThreshold) return "Ball path drifting right (pushing the ball).";
  return "Ball path relatively straight.";
}

function generateFeedbackRearView(m) {
  let strengths = [];
  let improvements = [];
  let practiceFocus = [];

  // Approach Path
  // Horizontal ankle movement is a preliminary measurement.
  // It does not independently establish lane drift.
  if (m.drift != null) {
    if (Math.abs(m.drift) <= 20) {
      strengths.push("Limited horizontal ankle movement detected in the video.");
    } else {
      practiceFocus.push(
        "Review approach alignment from a fixed rear camera position"
      );
    }
  }

  // Swing plane
  if (m.swingAvg != null) {
    if (Math.abs(m.swingAvg) <= 10) {
      strengths.push("Consistent swing plane under the shoulder.");
    } else if (m.swingAvg > 10) {
      improvements.push(
        "The swing moves across your body. Allow the arm swing to stay directly under the shoulder."
      );
      practiceFocus.push("Foul Line Swing Drill");
    } else {
      improvements.push(
        "The swing moves away from your body line. Focus on keeping the swing closer to the body."
      );
      practiceFocus.push("Foul Line Swing Drill");
    }
  }

  // Shoulder Alignment
  if (m.shoulderAvg != null) {
    if (Math.abs(m.shoulderAvg) <= 10) {
      strengths.push("Shoulders remain reasonably square to the target line.");
    } else if (m.shoulderAvg > 10) {
      improvements.push(
        "Shoulders open early. Maintain shoulder alignment longer through release."
      );
    } else {
      improvements.push(
        "Shoulders appear closed at release. Allow the upper body to stay relaxed and neutral."
      );
    }
  }

  // Balance / Upper Body Alignment
  if (m.offsetAvg != null) {
    if (Math.abs(m.offsetAvg) <= 15) {
      strengths.push("Good balance and posture through the delivery.");
    } else if (m.offsetAvg > 15) {
      improvements.push(
        "You lean left at release. Stay centered over the slide foot."
      );
      practiceFocus.push("One-Step Balance Drill");
    } else {
      improvements.push(
        "You lean right at release. Work on maintaining balance throughout the finish."
      );
      practiceFocus.push("One-Step Balance Drill");
    }
  }

  // Release Point
  // Wrist position is not yet a confirmed ball release.
  if (m.releaseWristX != null) {
    const diff = m.releaseWristX - m.targetX;

    if (Math.abs(diff) <= 15) {
      strengths.push("Wrist position remained near the camera centerline.");
    } else {
      practiceFocus.push(
        "Review wrist alignment using a consistent rear camera angle"
      );
    }
  }

  // Ball path
  if (m.ballPathText === "Ball path not clearly detected.") {
    // Missing tracking data is not a bowling mistake.
    // Do not count this as a technique problem.
    practiceFocus.push("Improve camera view for ball tracking");
  } else if (m.ballPathText.includes("straight")) {
    strengths.push("The detected ball path remained relatively straight.");
  } else {
    improvements.push(m.ballPathText);
  }

  let report = "BOWLING COACH REPORT\n";
  report += "==============================\n\n";

  // Overall Assessment
  report += "OVERALL ASSESSMENT\n";

  const validMeasurements = [
    m.swingAvg,
    m.shoulderAvg,
    m.offsetAvg
  ].filter(value => Number.isFinite(value)).length;

  const hasReliableMeasurements = validMeasurements >= 2;

  if (!hasReliableMeasurements) {
    report +=
      "Insufficient body tracking for a reliable assessment. Try recording again with the entire bowler visible.\n\n";
  } else if (improvements.length === 0) {
    report +=
      "Excellent. Your approach shows strong fundamentals and consistent mechanics.\n\n";
  } else if (improvements.length <= 2) {
    report +=
      "Good. Your fundamentals are solid with a few areas that can improve consistency.\n\n";
  } else {
    report +=
      "Needs minor adjustment. Focus on the priority improvements below before making other changes.\n\n";
  }

  // Strengths
  report += "STRENGTHS\n";

  if (strengths.length) {
    strengths.slice(0, 4).forEach(s => {
      report += s + "\n";
    });
  } else {
    report += "Continue building consistency through practice.\n";
  }

  report += "\n";

  // Improvements
  report += "PRIORITY IMPROVEMENTS\n";

  if (improvements.length) {
    improvements.slice(0, 3).forEach(i => {
      report += i + "\n\n";
    });
  } else {
    report += "No major issues detected.\n";
  }

  report += "\n\n";
  report += "NEXT PRACTICE FOCUS\n";

  if (practiceFocus.length) {
    const unique = [...new Set(practiceFocus)];

    unique.slice(0, 2).forEach(d => {
      report += "." + d + "\n";
    });
  } else {
    report += "Maintain current form and repeat successful shots.\n";
  }

  return report;
}

window.analyzeVideoRearView = analyzeVideoRearView;
window.generateFeedbackRearView = generateFeedbackRearView;
window.drawBallTrajectory = drawBallTrajectory;