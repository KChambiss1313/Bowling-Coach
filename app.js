let mediaStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let lastShotBlob = null;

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
const capabilities = videoTrack.getCapabilities();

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
      mediaStream.getVideoTracks()[0].label
    );
      
    console.log(
      "Settings:",
      mediaStream.getVideoTracks()[0].getSettings()
    );

    overlay.width = preview.videoWidth || preview.clientWidth;
    overlay.height = preview.videoHeight || preview.clientHeight;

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

  recordedChunks = [];
  lastShotBlob = null;
  analysisDiv.textContent = 'Recording shot… Bowl your 4‑step approach.';
  overlayText.textContent = 'Recording…';

  mediaRecorder = new MediaRecorder(mediaStream);

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    lastShotBlob = new Blob(recordedChunks, { type: 'video/webm' });
    saveClipBtn.disabled = false;
    analyzeBtn.disabled = false;
    analysisDiv.textContent = "";
    overlayText.textContent = "";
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
  analysisDiv.textContent = "Analyzing...";
  analyzeShot(lastShotBlob);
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
  analyzeBtn.disabled = true;
  analysisDiv.textContent = "Preparing video...";

  const offVideo = document.createElement('video');
  const videoURL = URL.createObjectURL(blob);

  try{
    console.log("Starting analysis");
    console.log("Recorded video size:", blob.size)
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

    console.log("Video loaded suddessfully");
    console.log("Video duration:", offVideo.duration);

    analysisDiv.textContent = "Analyzing bowling approach...";

    overlay.width = offVideo.videoWidth;
    overlay.height = offVideo.videoHeight;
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
  
    console.log("Pose detection completed", metrics);

    refreshShotSelectors();

  const feedback = window.generateFeedbackRearView(metrics);
  
  analysisDiv.textContent = feedback;
  
  console.log("Analysis completed successfully");

  } catch (error) {
    console.error("ANALYSIS ERROR:", error);

    analysisDiv.textContent =
      "Analysis failed: " + error.message;

  } finally {
    analyzeBtn.disabled = false;
    overlay.style.display = "none";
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

  document.getElementById('compareResults').textContent = result;
}

document.addEventListener('DOMContentLoaded', () => {
  const compareBtn = document.getElementById('compareBtn');

  if (compareBtn) {
    compareBtn.addEventListener('click', compareShots);
  }
});