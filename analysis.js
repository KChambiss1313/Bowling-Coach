let poseDetector = null;

const shotHistory = []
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

  await video.play();

  for (let i = 0; i < frameCount; i++) {
    const t = Math.min(step * i, duration - 0.05);
    await seekVideo(video, t);

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const poses = await detector.estimatePoses(canvas, { flipHorizontal: false });
    const kps = poses && poses[0] ? poses[0].keypoints : null;

    if (kps) {
      drawSkeletonRearView(ctx, kps);

      const by = {};
      kps.forEach(k => (by[k.name] = k));

      const ankle = by['right_ankle'] || by['left_ankle'];
      if (ankle && ankle.score > 0.4) ankleXs.push(ankle.x);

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
     const frameTensor = tf.browser.fromPixels(canvas);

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
        drawBall(ctx, ball);      }
     }

  video.pause();

  const drift = computeFootDrift(ankleXs);
  const swingAvg = average(swingAngles);
  const offsetAvg = average(shoulderHipOffsets);
  const shoulderAvg = average(shoulderAngles);
  const ballPathText = analyzeBallPath(ballPath);

  const shot = {
      id: Date.now(),

      timestamp: new Date().toLocaleTimeString(),

      drift,

      swingAvg,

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
    offsetAvg,
    shoulderAvg,
    releaseWristX,
    targetX,
    ballPathText
  };
}

// --- helpers ---

function seekVideo(video, time) {
  return new Promise((resolve) => {
    const handler = () => {
      video.removeEventListener('seeked', handler);
      resolve();
    };
    video.addEventListener('seeked', handler);
    video.currentTime = time;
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

  if(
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

  const shoulder = by['right_shoulder'] || by['left_shoulder'];
  const wrist = by['right_wrist'] || by['left_wrist'];
  
  if (!shoulder ||
      !wrist ||
      shoulder.score < 0.4 ||
      wrist.score < 0.4
  ) {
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
  let txt = 'Bowling Form Analysis (Rear View)\n---------------------------------\n';

  // Drift
  if (m.drift == null) {
    txt += '\nApproach path: Could not track your feet clearly. Make sure your legs are fully in frame.\n';
  } else {
    txt += `\nApproach path drift: ${m.drift.toFixed(1)} px.\n`;
    if (m.drift > 20) {
      txt += '- You are drifting left during your 4‑step approach. Try walking straighter toward your target.\n';
    } else if (m.drift < -20) {
      txt += '- You are drifting right during your 4‑step approach. Work on a more direct path to the foul line.\n';
    } else {
      txt += '- Your approach path looks relatively straight.\n';
    }
  }

  // Swing plane
 
    if (m.swingAvg == null) {
    txt += '\nSwing plane: Could not reliably see your arm swing. Ensure your bowling arm is visible the whole time.\n';
  } else {
    txt += `\nSwing plane angle: ${m.swingAvg.toFixed(1)}°.\n`;
    if (m.swingAvg > 10) {
      txt += '- Your swing is drifting left (across your body). Focus on a straighter swing under your shoulder.\n';
    } else if (m.swingAvg < -10) {
      txt += '- Your swing is drifting right. Keep the ball closer to your body line through the swing.\n';
    } else {
      txt += '- Your swing plane looks fairly straight.\n';
    }
  }

  if (m.shoulderAvg != null) {

     txt += `\nShoulder alignment: ${m.shoulderAvg.toFixed(1)}°.\n`;

     if (m.shoulderAvg > 10) {
         
         txt += '- Your shoulders appear open to the target line.\n';

     } else if (m.shoulderAvg < -10) {

         txt += '- Your shoulders appear closed at release.\n';

     } else {

         txt += '- Your shoulders appear reasonably square.\n';

     }

    
  }
  // Shoulder–hip alignment
  if (m.offsetAvg == null) {
    txt += '\nUpper body alignment: Could not clearly detect shoulders/hips.\n';
  } else {
    txt += `\nShoulder–hip lateral offset: ${m.offsetAvg.toFixed(1)}% of shoulder width.\n`;
    if (m.offsetAvg > 15) {
      txt += '- You appear to be leaning left at the line. Try to stay more centered over your slide foot.\n';
    } else if (m.offsetAvg < -15) {
      txt += '- You appear to be leaning right. Make sure your spine stays balanced over your base.\n';
    } else {
      txt += '- Your upper body looks reasonably centered.\n';
    }
  }

  // Release alignment
  if (m.releaseWristX == null) {
    txt += `\nRelease alignment: Could not confidently detect your release point.\n`;
  } else {
    const diff = m.releaseWristX - m.targetX;
    txt += `\nRelease vs target: ${diff.toFixed(1)} px from target line.\n`;
    if (diff > 15) {
       txt += '- Ball is leaving left of your target. Check your last step and swing direction.\n';
    } else if (diff < -15) {
      txt += '- Ball is leaving right of your target. Make sure your hand stays behind/under the ball through release.\n';
    } else {
      txt += '- Release looks close to your intended target line.\n';
    }
  }

  // Ball path
  txt += `\nBall path: ${m.ballPathText}\n`;

  txt += '\nTips:\n';
  txt += '- Keep the phone low and centered behind you, showing your whole body and the lane.\n';
  txt += '- Use consistent positioning so you can compare shots over time.\n';

  return txt;
}

//
// Expose main functions
//
window.analyzeVideoRearView = analyzeVideoRearView;
window.generateFeedbackRearView = generateFeedbackRearView;
window.shotHistory = shotHistory;








