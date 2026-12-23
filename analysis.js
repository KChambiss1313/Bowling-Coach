let poseDetector = null;

const shotHistory = [];
window.shotHistory = shotHistory;

async function initPoseDetector() {
  if (poseDetector) return poseDetector;
  poseDetector = await poseDetection.createDetector(
    poseDetection.SupportedModels.MoveNet,
    { modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING }
  );
  return poseDetector;
}

async function analyzeVideoRearView(video, canvas, ctx) {
  const detector = await initPoseDetector();

  const frameCount = 32;
  const duration = video.duration || 1;
  const step = duration / frameCount;

  const ankleXs = [];
  const swingAngles = [];
  const shoulderHipOffsets = [];
  const shoulderAngles = [];
  const ballPath = [];

  let releaseWristX = null;
  let releaseWristY = -Infinity;

  const targetX = canvas.width / 2;

  await video.pause();

  for (let i = 0; i < frameCount; i++) {
    const t = Math.min(step * i, duration - 0.05);
    await seekVideo(video, t);

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const poses = await detector.estimatePoses(canvas, { flipHorizontal: false });
    const kps = poses && poses[0] ? poses[0].keypoints : null;
    
    // Capture the original video frame before drawing skeleton
    const frameTensor = tf.browser.fromPixels(canvas);

    if (kps) {
      drawSkeletonRearView(ctx, kps);

      const by = {};
      kps.forEach(k => (by[k.name] = k));

 // Track the same ankle throughout the approach.
// Ignore frames where detection confidence is low.

const ankle = by['right_ankle'];

if (ankle && ankle.score > 0.4) {
  ankleXs.push(ankle.x);
} 

      const swingAngle = swingPlaneAngle(kps);
      if (swingAngle != null) swingAngles.push(swingAngle);

      const offset = lateralOffset(kps);
      if (offset != null) shoulderHipOffsets.push(offset);
      const shoulderAngle = shoulderLineAngle(kps);

      if (shoulderAngle != null) {
        shoulderAngles.push(shoulderAngle);
      }

      const wrist = by['right_wrist'] || by['left_wrist'];

      if (wrist && wrist.score > 0.4) {

        if (wrist.y > releaseWristY) {

          releaseWristY = wrist.y;
          releaseWristX = wrist.x;

        }
      }

    }

    // Ball detection
    
    let ball = null;

    if (window.detectBall) {
      try {
        ball = await window.detectBall(frameTensor);
      } catch (e) {
        console.warn("Ball detection disabled:", e);
      }
    }

    tf.dispose(frameTensor);

    if (ball) {
      ballPath.push({ x: ball.x, y: ball.y });
      drawBall(ctx, ball);
    }
  }

  video.pause();

  const drift = computeFootDrift(ankleXs);

  const swingAvg = average(swingAngles);

  const swingVariability = calculateSwingVariability(swingAngles);

  const offsetAvg = average(shoulderHipOffsets);

  const shoulderAvg = average(shoulderAngles);

  const ballPathText = analyzeBallPath(ballPath);

  const shot = {
    id: Date.now(),

    timestamp: new Date().toLocaleTimeString(),

    drift,

    swingAvg,

    swingVariability,

    offsetAvg,

    shoulderAvg,

    releaseWristX,

    targetX,

    ballPathText,

    ballTrack: [...ballPath]
  };

  shotHistory.push(shot);

  // Keep only the most recent 50 shots
  if (shotHistory.length > 50) {
    shotHistory.shift();
  }

  console.log("Shot History:", shotHistory);

  return {
    drift,
    swingAvg,
    swingVariability,
    offsetAvg,
    shoulderAvg,
    releaseWristX,
    targetX,
    ballPathText
  };  
}

// --- helpers ---

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {

    let timeout;

    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', onLoaded);
      video.removeEventListener('error', onError);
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
      reject(new Error("Video frame could not be loaded"));
    };

    // Prevent indefinite waiting
    timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Video frame seeking timed out"));
    }, 10000);

    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadeddata', onLoaded);
    video.addEventListener('error', onError);

    // Already at the requested frame?
    if (
      Math.abs(video.currentTime - time) < 0.001 &&
      !video.seeking &&
      video.readyState >= 2
    ) {
      finish();
      return;
    }

    // Move to the requested video frame
    if (Math.abs(video.currentTime - time) >= 0.001) {
      video.currentTime = time;
    }
  });
}

function drawSkeletonRearView(ctx, keypoints) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  ctx.lineWidth = 3;
  ctx.strokeStyle = 'lime';
  ctx.fillStyle = 'red';

  keypoints.forEach(kp => {
    if (kp.score < 0.4) return;
    ctx.beginPath();
    ctx.arc(kp.x, kp.y, 4, 0, Math.PI * 2);
    ctx.fill();
  });

  const by = {};
  keypoints.forEach(k => (by[k.name] = k));

  const pairs = [
    ['left_shoulder', 'right_shoulder'],
    ['left_hip', 'right_hip'],
    ['left_shoulder', 'left_hip'],
    ['right_shoulder', 'right_hip'],
    ['left_hip', 'left_knee'],
    ['left_knee', 'left_ankle'],
    ['right_hip', 'right_knee'],
    ['right_knee', 'right_ankle'],
    ['right_shoulder', 'right_elbow'],
    ['right_elbow', 'right_wrist'],
    ['left_shoulder', 'left_elbow'],
    ['left_elbow', 'left_wrist']
  ];

  pairs.forEach(([a, b]) => {
    const p1 = by[a];
    const p2 = by[b];
    if (!p1 || !p2 || p1.score < 0.4 || p2.score < 0.4) return;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  });
}

function drawBall(ctx, ball) {
  ctx.strokeStyle = 'yellow';
  ctx.lineWidth = 3;
  ctx.strokeRect(ball.x, ball.y, ball.w, ball.h);
}

function lateralOffset(keypoints) {

  const by = {};
  keypoints.forEach(k => (by[k.name] = k));

  const ls = by['left_shoulder'];
  const rs = by['right_shoulder'];
  const lh = by['left_hip'];
  const rh = by['right_hip'];

  if (
    !ls || !rs || !lh || !rh ||
    ls.score < 0.4 ||
    rs.score < 0.4 ||
    lh.score < 0.4 ||
    rh.score < 0.4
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
  keypoints.forEach(k => (by[k.name] = k));

  const ls = by['left_shoulder'];
  const rs = by['right_shoulder'];

  if (
    !ls ||
    !rs ||
    ls.score < 0.4 ||
    rs.score < 0.4
  ) {
    return null;
  }

  const dx = rs.x - ls.x;
  const dy = rs.y - ls.y;

  return Math.atan2(dy, dx) * 180 / Math.PI;
}

function swingPlaneAngle(keypoints) {

  const by = {};
  keypoints.forEach(k => (by[k.name] = k));

  const rightShoulder = by['right_shoulder'];
  const rightWrist = by['right_wrist'];

  const leftShoulder = by['left_shoulder'];
  const leftWrist = by['left_wrist'];

  let shoulder = null;
  let wrist = null;

  // Prefer the arm with the strongest detection confidence

  const rightConfidence =
    rightShoulder && rightWrist
      ? Math.min(rightShoulder.score, rightWrist.score)
      : 0;

  const leftConfidence =
    leftShoulder && leftWrist
      ? Math.min(leftShoulder.score, leftWrist.score)
      : 0;

  if (rightConfidence >= leftConfidence &&
      rightConfidence >= 0.4) {

    shoulder = rightShoulder;
    wrist = rightWrist;

  } else if (leftConfidence >= 0.4) {

    shoulder = leftShoulder;
    wrist = leftWrist;

  } else {

    return null;

  }

  const dx = wrist.x - shoulder.x;
  const dy = wrist.y - shoulder.y;

  return Math.atan2(dx, dy) * 180 / Math.PI;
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

  const squaredDifferences = angles.map(angle => {
    return Math.pow(angle - avg, 2);
  });

  const variance = average(squaredDifferences);

  return Math.sqrt(variance);
}

function analyzeBallPath(path) {
  if (!path || path.length < 5) return 'Ball path not clearly detected.';
  const startX = path[0].x;
  const endX = path[path.length - 1].x;
  const diff = endX - startX;
  if (diff > 25) return 'Ball path drifting left (pulling the ball).';
  if (diff < -25) return 'Ball path drifting right (pushing the ball).';
  return 'Ball path relatively straight.';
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

    strengths.push(
      "Limited horizontal ankle movement detected in the video."
    );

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
      improvements.push("The swing moves across your body. Allow the arm swing to stay directly under the shoulder."
      );
      practiceFocus.push("Foul Line Swing Drill");
    } else {
      improvements.push("The swing moves away from your body line. Focus on keeping the swing closer to the body."
      );
      practiceFocus.push("Foul Line Swing Drill");
    }
  }
  //Shoulder Alignment

  if (m.shoulderAvg != null) {
    if (Math.abs(m.shoulderAvg) <= 10) {
      strengths.push("Shoulders remain reasonably square to the target line.");
    } else if (m.shoulderAvg > 10) {
      improvements.push("Shoulders open early. Maintain shoulder alignment longer through release.")
    } else {
      improvements.push("Shoulders appear closed at release. Allow the upper body to stay relaxed and neutral.")
    }
  }

  // Balance / Upper Body Alignment

  if (m.offsetAvg != null) {
    if (Math.abs(m.offsetAvg) <= 15) {
      strengths.push("Good balance and posture through the delivery.");
    } else if (m.offsetAvg > 15) {
      improvements.push("You lean left at release. Stay centered over the slide foot.");
      practiceFocus.push("One-Step Balance Drill");
    } else {
      improvements.push("You lean right at release. Work on maintaining balance throughout the finish.");
      practiceFocus.push("One-Step Balance Drill");
    }
  }

// Release Point
// Wrist position is not yet a confirmed ball release.

if (m.releaseWristX != null) {

  const diff = m.releaseWristX - m.targetX;

  if (Math.abs(diff) <= 15) {

    strengths.push(
      "Wrist position remained near the camera centerline."
    );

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

    strengths.push(
      "The detected ball path remained relatively straight."
    );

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









