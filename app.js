let mediaStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let lastShotBlob = null;

const preview = document.getElementById('preview');
const overlay = document.getElementById('overlay');
const octx = overlay.getContext('2d');
const overlayText = document.getElementById('overlayText');
const startCameraBtn = document.getElementById('startCameraBtn');
const recordBtn = document.getElementById('recordBtn');
const analyzeBtn = document.getElementById('analyzeBtn');
const analysisDiv = document.getElementById('analysis');
const floatingRecordBtn = document.getElementById('floatingRecordBtn');
const saveClipBtn = document.getElementById('saveClipBtn');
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

    overlay.width = preview.videoWidth || preview.clientWidth;
    overlay.height = preview.videoHeight || preview.clientHeight;

    overlayText.textContent = "Camera ready. Position phone behind you.";
    recordBtn.disabled = false;
    floatingRecordBtn.style.display = "block";

  } catch (e) {
    overlayText.textContent = "Camera access denied or unavailable.";
    console.error(e);
  }
});

recordBtn.addEventListener('click', () => {
  if (!mediaStream) return;

  recordedChunks = [];
  lastShotBlob = null;
  analysisDiv.textContent = 'Recording shot… Bowl your 4‑step approach.';
  overlayText.textContent = 'Recording…';

  mediaRecorder = new MediaRecorder(mediaStream, { mimeType: 'video/webm;codecs=vp9' });

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    lastShotBlob = new Blob(recordedChunks, { type: 'video/webm' });
    saveClipBtn.disabled = false;
    analysisDiv.textContent = 'Shot recorded. Analyzing…';
    overlayText.textContent = 'Analyzing…';
    analyzeShot(lastShotBlob);
  };

  mediaRecorder.start();

  // Auto‑stop after ~8 seconds
  setTimeout(() => {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
    }
  }, 8000);
});

analyzeBtn.addEventListener('click', () => {
  if (!lastShotBlob) return;
  analysisDiv.textContent = 'Re‑analyzing last shot…';
  overlayText.textContent = 'Analyzing…';
  analyzeShot(lastShotBlob);
});

floatingRecordBtn.addEventListener('click', () => {
  recordBtn.click();
});

saveClipBtn.addEventListener('click', () => {
  if (!lastShotBlob) return;

  const url = URL.createObjectURL(lastShotBlob);
  const a = document.createElement('a');
  a.href = url;

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  a.download = `bowling-shot-${timestamp}.webm`;

  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  URL.revokeObjectURL(url);
});  

async function analyzeShot(blob) {
  analyzeBtn.disabled = false;

  const offVideo = document.createElement('video');
  offVideo.src = URL.createObjectURL(blob);
  offVideo.muted = true;
  offVideo.playsInline = true;

  await new Promise((resolve) => {
    offVideo.onloadedmetadata = () => resolve();
  });

  overlay.width = preview.videoWidth || preview.clientWidth;
  overlay.height = preview.videoHeight || preview.clientHeight;

  const metrics = await window.analyzeVideoRearView(offVideo, overlay, octx);
  
  refreshShotSelectors();

  const feedback = window.generateFeedbackRearView(metrics);
  
  analysisDiv.textContent = feedback;
  overlayText.textContent = 'Done. Record next shot when ready.';
  analyzeBtn.disabled = false;
}

function refreshShotSelectors() {
  const a = document.getElementById('shotA');
  const b = document.getElementById('shotB');

  if (!a || !b) return;

  a.innerHTML = '';
  b.innerHTML = '';

  window.shotHistory.forEach((shot, i) => {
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

  if (window.shotHistory.length === 0)
    return null;

  let best = window.shotHistory[0];

  for (const shot of window.shotHistory) {

    if (scoreShot(shot) < scoreShot(best)) {
      best = shot;
    }
  }

  return best;
}
  
  function compareShots() {
    const aIndex = parseInt(document.getElementById('shotA').value);
    const bIndex = parseInt(document.getElementById('shotB').value);

    const shotA = window.shotHistory[aIndex];
    const shotB = window.shotHistory[bIndex];

    if (!shotA || !shotB) return;

    const driftWinner =
      Math.abs(shotA.drift) < Math.abs(shotB.drift)
        ? 'Shot A'
        : 'Shot B';

    const swingWinner =
      Math.abs(shotA.swingAvg) < Math.abs(shotB.swingAvg)
        ? 'Shot A'
        : 'Shot B';

    const offsetWinner =
      Math.abs(shotA.offsetAvg) < Math.abs(shotB.offsetAvg)
        ? 'Shot A'
        : 'Shot B';

    const result = `
SHOT COMPARISON

Approach Drift
--------------
Shot A: ${shotA.drift?.toFixed(1)}
Shot B: ${shotB.drift?.toFixed(1)}
Better: ${driftWinner}

Swing Plane
-----------
Shot A: ${shotA.swingAvg?.toFixed(1)}
Shot B: ${shotB.swingAvg?.toFixed(1)}
Better: ${swingWinner}

Shoulder/Hip Offset
-------------------
Shot A: ${shotA.offsetAvg?.toFixed(1)}
Shot B: ${shotB.offsetAvg?.toFixed(1)}
Better: ${offsetWinner}

Release Position
----------------
Shot A: ${shotA.releaseWristX?.toFixed(1)}
Shot B: ${shotB.releaseWristX?.toFixed(1)}
`;

  document.getElementById('compareResults').textContent =
    result;
}

  document.addEventListener('DOMContentLoaded', () => {

  const compareBtn =
    document.getElementById('compareBtn');

  if (compareBtn) {
    compareBtn.addEventListener(
      'click',
      compareShots
    );
  }
  });
  
function scoreShot(shot) {
  return (
    Math.abs(shot.drift || 0) +
    Math.abs(shot.swingAvg || 0) +
    Math.abs(shot.offsetAvg || 0)
  );
}

function getBestShot() {
  if (!window.shotHistory || window.shotHistory.length === 0) {
    return null;
  }

  let best = window.shotHistory[0];

  for (const shot of window.shotHistory) {
    if (scoreShot(shot) < scoreShot(best)) {
      best = shot;
    }
  }

  return best;
}

function compareShots() {
  const aIndex = parseInt(document.getElementById('shotA').value);
  const bIndex = parseInt(document.getElementById('shotB').value);

  const shotA = window.shotHistory[aIndex];
  const shotB = window.shotHistory[bIndex];

  if (!shotA || !shotB) return;

  const driftWinner =
    Math.abs(shotA.drift) < Math.abs(shotB.drift)
      ? 'Shot A'
      : 'Shot B';

  const swingWinner =
    Math.abs(shotA.swingAvg) < Math.abs(shotB.swingAvg)
      ? 'Shot A'
      : 'Shot B';

  const offsetWinner =
    Math.abs(shotA.offsetAvg) < Math.abs(shotB.offsetAvg)
      ? 'Shot A'
      : 'Shot B';

  const result = `
SHOT COMPARISON

Approach Drift
--------------
Shot A: ${shotA.drift?.toFixed(1)}
Shot B: ${shotB.drift?.toFixed(1)}
Better: ${driftWinner}

Swing Plane
-----------
Shot A: ${shotA.swingAvg?.toFixed(1)}
Shot B: ${shotB.swingAvg?.toFixed(1)}
Better: ${swingWinner}

Shoulder/Hip Offset
-------------------
Shot A: ${shotA.offsetAvg?.toFixed(1)}
Shot B: ${shotB.offsetAvg?.toFixed(1)}
Better: ${offsetWinner}

Release Position
----------------
Shot A: ${shotA.releaseWristX?.toFixed(1)}
Shot B: ${shotB.releaseWristX?.toFixed(1)}
`;

  document.getElementById('compareResults').textContent = result;
}

document.addEventListener('DOMContentLoaded', () => {
  const compareBtn = document.getElementById('compareBtn');

  if (compareBtn) {
    compareBtn.addEventListener('click', compareShots);
  }
});  
  