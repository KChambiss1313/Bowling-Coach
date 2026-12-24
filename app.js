let mediaStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let lastShotBlob = null;
let lastShotId = null;

// Store the 10 most recent video recordings
const recordedShots = [];

window.recordedShots = recordedShots;

const preview = document.getElementById('preview');
const zoomControls = document.getElementById('zoomControls');
const zoomSlider = document.getElementById('zoomSlider');
const zoomValue = document.getElementById('zoomValue');
const overlay = document.getElementById('overlay');
const octx = overlay.getContext('2d');
const overlayText = document.getElementById('overlayText');
const startCameraBtn = document.getElementById('startCameraBtn');
const recordBtn = document.getElementById('recordBtn');
const analyzeBtn = document.getElementById('analyzeBtn');
const analysisDiv = document.getElementById('analysis');
const saveClipBtn = document.getElementById('saveClipBtn');

function getSupportedRecordingMimeType() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4'
  ];
  return candidates.find(type => MediaRecorder.isTypeSupported(type)) || '';
}

// Camera zoom slider
zoomSlider.addEventListener('input', async () => {
  if (!mediaStream) return;

  const videoTrack = mediaStream.getVideoTracks()[0];
  const zoom = Number(zoomSlider.value);

  try {
    await videoTrack.applyConstraints({
      advanced: [{ zoom: zoom }]
    });

    const actualZoom = videoTrack.getSettings().zoom;

    zoomValue.textContent =
      Number(actualZoom ?? zoom).toFixed(1) + "x";

    console.log("Camera zoom:", actualZoom);
  } catch (error) {
    console.error("Camera zoom failed:", error);
    zoomValue.textContent = "Zoom unavailable";
  }
});

startCameraBtn.addEventListener('click', async () => {
  console.log("Use Camera button clicked");

  try {
    // Try strict rear camera first
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { exact: "environment" }
        },
        audio: false
      });
    } catch (err) {
      console.warn("Strict rear camera failed, falling back;", err);

      // Fallback: request rear camera without exact
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment"
        },
        audio: false
      });
    }

    preview.srcObject = mediaStream;
    await preview.play();

    // Check camera zoom capabilities
    const videoTrack = mediaStream.getVideoTracks()[0];
    const capabilities = videoTrack.getCapabilities ? videoTrack.getCapabilities() : {};

    if (capabilities.zoom) {
      zoomSlider.min = capabilities.zoom.min;
      zoomSlider.max = capabilities.zoom.max;
      zoomSlider.step = capabilities.zoom.step || 0.1;

      const currentZoom =
        videoTrack.getSettings().zoom || capabilities.zoom.min;

      zoomSlider.value = currentZoom;
      zoomValue.textContent = Number(currentZoom).toFixed(1) + "x";

      zoomControls.style.display = "block";

      console.log("Camera zoom supported:", capabilities.zoom);
    } else {
      zoomControls.style.display = "none";
      console.log("Camera zoom not supported by this browser");
    }

    overlay.style.display = 'none';
    console.log(
      "Video dimensions:",
      preview.videoWidth,
      preview.videoHeight
    );

    console.log(
      "Camera label:",
      videoTrack.label
    );

    console.log(
      "Settings:",
      videoTrack.getSettings()
    );

    overlay.width = preview.videoWidth || preview.clientWidth || 640;
    overlay.height = preview.videoHeight || preview.clientHeight || 480;

    overlayText.textContent = "";

    console.log("SHOWING RECORD BUTTON");

    recordBtn.style.display = "inline-block";
    recordBtn.disabled = false;
  } catch (e) {
    overlayText.textContent = "Camera access denied or unavailable.";
    console.error(e);
  }
});

recordBtn.addEventListener('click', () => {
  if (!mediaStream) return;
  if (mediaRecorder && mediaRecorder.state === 'recording') return;

  recordedChunks = [];
  lastShotBlob = null;
  lastShotId = Date.now();
  const shotTimestamp = new Date(lastShotId).toLocaleTimeString();

  analysisDiv.textContent = 'Recording shot… Bowl your 4‑step approach.';
  overlayText.textContent = 'Recording…';

  const mimeType = getSupportedRecordingMimeType();
  mediaRecorder = mimeType
    ? new MediaRecorder(mediaStream, { mimeType })
    : new MediaRecorder(mediaStream);

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    const blobType = mediaRecorder.mimeType || mimeType || 'video/webm';
    lastShotBlob = new Blob(recordedChunks, { type: blobType });

    // Save recording to session history
    recordedShots.push({
      id: lastShotId,
      timestamp: shotTimestamp,
      blob: lastShotBlob
    });

    // Keep only the 10 newest recordings
    if (recordedShots.length > 10) {
      recordedShots.shift();
    }

    console.log("Recorded Video History:", recordedShots);

    refreshReplayShots();

    saveClipBtn.disabled = false;
    analyzeBtn.disabled = false;

    analysisDiv.textContent = "";
    overlayText.textContent = "";

    analyzeShot(lastShotBlob, lastShotId);
  };

  mediaRecorder.start(250);

  // Auto‑stop after ~8 seconds
  setTimeout(() => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
    }
  }, 8000);
});

analyzeBtn.addEventListener('click', () => {
  if (!lastShotBlob) return;
  analysisDiv.textContent = "Analyzing...";
  analyzeShot(lastShotBlob, lastShotId);
});

saveClipBtn.addEventListener('click', () => {
  if (!lastShotBlob) return;

  const url = URL.createObjectURL(lastShotBlob);
  const a = document.createElement('a');
  a.href = url;

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const ext = lastShotBlob.type.includes('mp4') ? 'mp4' : 'webm';
  a.download = `bowling-shot-${timestamp}.${ext}`;

  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  URL.revokeObjectURL(url);
});

async function analyzeShot(blob, shotId = null) {
  analyzeBtn.disabled = true;
  analysisDiv.textContent = "Preparing video...";

  const offVideo = document.createElement('video');
  const videoURL = URL.createObjectURL(blob);

  try {
    console.log("Starting analysis");
    console.log("Recorded video size:", blob.size);
    console.log("Recorded video type:", blob.type);

    offVideo.src = videoURL;
    offVideo.muted = true;
    offVideo.playsInline = true;
    offVideo.preload = "auto";

    // Wait for video metadata, but detect loading failures.
    await Promise.race([
      new Promise((resolve, reject) => {
        offVideo.onloadedmetadata = resolve;
        offVideo.onerror = () => {
          reject(new Error("Recorded video could not be loaded"));
        };
        offVideo.load();
      }),
      new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error("Video loading timed out"));
        }, 15000);
      })
    ]);

    console.log("Video loaded successfully");
    console.log("Video duration:", offVideo.duration);

    analysisDiv.textContent = "Analyzing bowling approach...";

    overlay.width = offVideo.videoWidth || preview.videoWidth || 640;
    overlay.height = offVideo.videoHeight || preview.videoHeight || 480;
    overlay.style.display = "block";

    console.log("Starting pose detection");

    const metrics = await Promise.race([
      window.analyzeVideoRearView(offVideo, overlay, octx),
      new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error("Pose analysis timed out"));
        }, 60000);
      })
    ]);

    const history = window.shotHistory || [];
    if (shotId != null && history.length > 0) {
      const latestShot = history[history.length - 1];
      if (latestShot && latestShot.recordingId == null) {
        latestShot.recordingId = shotId;
      }
    }

    console.log("Pose detection completed", metrics);

    refreshShotSelectors();

    const feedback = window.generateFeedbackRearView(metrics);

    analysisDiv.textContent = feedback;

    // Keep overlay visible so the drawn trajectory remains on screen after analysis
    overlay.style.display = "block";

    console.log("Analysis completed successfully");
  } catch (error) {
    console.error("ANALYSIS ERROR:", error);
    overlay.style.display = "none";
    analysisDiv.textContent = "Analysis failed: " + error.message;
  } finally {
    analyzeBtn.disabled = false;
    URL.revokeObjectURL(videoURL);
  }
}

function refreshShotSelectors() {
  const a = document.getElementById('shotA');
  const b = document.getElementById('shotB');

  if (!a || !b) return;

  a.innerHTML = '';
  b.innerHTML = '';

  (window.shotHistory || []).forEach((shot, i) => {
    const label = `Shot ${i + 1} (${shot.timestamp})`;

    a.add(new Option(label, i));
    b.add(new Option(label, i));
  });
}

function scoreShot(shot) {
  return (
    Math.abs(shot.drift || 0) +
    Math.abs(shot.swingAvg || 0) +
    Math.abs(shot.offsetAvg || 0)
  );
}

function getBestShot() {
  if (!window.shotHistory || window.shotHistory.length === 0) return null;

  let best = window.shotHistory[0];

  for (const shot of window.shotHistory) {
    if (scoreShot(shot) < scoreShot(best)) {
      best = shot;
    }
  }

  return best;
}

function compareShots() {
  const results = document.getElementById('compareResults');

  const aIndex = Number(document.getElementById('shotA').value);
  const bIndex = Number(document.getElementById('shotB').value);

  const history = window.shotHistory || [];

  const shotA = history[aIndex];
  const shotB = history[bIndex];

  if (!shotA || !shotB) {
    results.textContent = "Please select two recorded shots.";
    return;
  }

  if (aIndex === bIndex) {
    results.textContent = "Please select two different shots.";
    return;
  }

  let report = "BOWLING SHOT COMPARISON\n";
  report += "========================\n\n";

  report += `SHOT A: ${shotA.timestamp}\n`;
  report += `SHOT B: ${shotB.timestamp}\n\n`;

  let differences = 0;
  let similar = 0;
  let unavailable = 0;

  function compareMetric(title, valueA, valueB, tolerance, tip) {
    report += title.toUpperCase() + "\n";
    report += "------------------------\n";

    if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) {
      report += "Insufficient tracking data to compare.\n\n";
      unavailable++;
      return;
    }

    const difference = Math.abs(valueB) - Math.abs(valueA);

    if (Math.abs(difference) <= tolerance) {
      report += "The two shots showed similar measurements.\n";
      similar++;
    } else if (difference < 0) {
      report += "Shot B showed less deviation from the reference.\n";
      differences++;
    } else {
      report += "Shot A showed less deviation from the reference.\n";
      differences++;
    }

    report += "\nCOACHING FOCUS:\n";
    report += tip + "\n\n";
  }

  compareMetric(
    "Approach Path",
    shotA.drift,
    shotB.drift,
    3,
    "Work toward a repeatable walking path. Keep your starting position and camera setup consistent."
  );

  compareMetric(
    "Swing Plane",
    shotA.swingAvg,
    shotB.swingAvg,
    2,
    "Focus on repeating a relaxed, natural arm swing. Check the video before making adjustments."
  );

  compareMetric(
    "Upper Body Alignment",
    shotA.offsetAvg,
    shotB.offsetAvg,
    3,
    "Maintain a balanced posture through your approach and finish."
  );

  compareMetric(
    "Shoulder Alignment",
    shotA.shoulderAvg,
    shotB.shoulderAvg,
    2,
    "Work on maintaining repeatable shoulder positioning throughout your delivery."
  );

  report += "OVERALL COMPARISON\n";
  report += "========================\n\n";

  if (differences === 0 && unavailable === 4) {
    report += "Not enough tracking data for a reliable comparison.\n";
  } else if (differences === 0) {
    report += "Both shots produced similar measurements in the available categories.\n";
  } else {
    report += "The shots showed measurable differences in ";
    report += differences + " categories.\n\n";

    report += "Review the video alongside these measurements to determine which movements were more effective.\n";
  }

  if (unavailable > 0) {
    report += "\nSome measurements were unavailable.\n";
  }

  report += "\nNEXT PRACTICE FOCUS\n";
  report += "========================\n\n";

  report += "Repeat several shots using the same camera position and zoom.\n";
  report += "Look for consistent movement patterns rather than judging a single delivery.\n";

  report += "\nNOTE: Smaller measurement values do not always mean better bowling technique. These comparisons are observational, not a definitive performance score.";

  results.textContent = report;
}

document.addEventListener('DOMContentLoaded', () => {
  const compareBtn = document.getElementById('compareBtn');

  if (compareBtn) {
    compareBtn.addEventListener('click', compareShots);
  }
});

// =====================================
// PHASE 5 - SHOT REPLAY CENTER
// =====================================

// Update the recorded shots dropdown
function refreshReplayShots() {
  const replaySelect = document.getElementById('replaySelect');

  if (!replaySelect) return;

  replaySelect.innerHTML = '';

  if (recordedShots.length === 0) {
    replaySelect.add(
      new Option('No recordings available', '')
    );

    replaySelect.disabled = true;
    return;
  }

  recordedShots.forEach((shot, index) => {
    const label = `Shot ${index + 1} (${shot.timestamp})`;

    replaySelect.add(
      new Option(label, index)
    );
  });

  replaySelect.disabled = false;

  // Automatically select the newest recording
  replaySelect.value = recordedShots.length - 1;

  loadReplayShot();
}

// =====================================
// SHOT REPLAY PLAYER
// =====================================

const replaySelect = document.getElementById('replaySelect');
const replayVideo = document.getElementById('replayVideo');
const playbackSpeed = document.getElementById('playbackSpeed');

let replayVideoURL = null;

// Load the selected recording
function loadReplayShot() {
  const index = Number(replaySelect.value);
  const shot = recordedShots[index];

  if (!shot) return;

  replayVideo.pause();

  // Release the previous video URL
  if (replayVideoURL) {
    URL.revokeObjectURL(replayVideoURL);
  }

  replayVideoURL = URL.createObjectURL(shot.blob);

  replayVideo.src = replayVideoURL;
  replayVideo.load();

  playbackSpeed.disabled = false;
  playbackSpeed.value = "1";
  replayVideo.playbackRate = 1;

  const history = window.shotHistory || [];
  const matchedShot = history.find(h => h.recordingId === shot.id);

  if (matchedShot && typeof window.redrawShotTrajectory === "function") {
    overlay.style.display = "block";
    window.redrawShotTrajectory(octx, matchedShot);
  }
}

// Change recordings
replaySelect.addEventListener('change', loadReplayShot);

// Slow-motion playback
playbackSpeed.addEventListener('change', () => {
  replayVideo.playbackRate = Number(playbackSpeed.value);
});