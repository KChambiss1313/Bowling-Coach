// =============================================
// BOWLING PERFORMANCE PRO
// OFFLINE MOVENET POSE TRACKER
// =============================================


// =============================================
// GLOBAL MODEL REFERENCES
// =============================================

let poseDetector = null;
let poseDetectorPromise = null;


// =============================================
// MODEL CONFIGURATION
// =============================================

const DEFAULT_MODEL_TYPE =
  "SinglePose.Lightning";


// =============================================
// TENSORFLOW BACKEND INITIALIZATION
// =============================================

async function initializeTensorFlowBackend() {

  if (typeof tf === "undefined") {
    throw new Error(
      "TensorFlow.js is not loaded."
    );
  }

  const backends = [
    "webgl",
    "wasm",
    "cpu"
  ];

  for (const backend of backends) {

    try {

      const success =
        await tf.setBackend(backend);

      if (!success) {
        continue;
      }

      await tf.ready();

      console.log(
        "TensorFlow backend initialized:",
        tf.getBackend()
      );

      return tf.getBackend();

    } catch (error) {

      console.warn(
        "TensorFlow backend unavailable:",
        backend,
        error
      );

    }

  }

  throw new Error(
    "No supported TensorFlow backend available."
  );
}


// =============================================
// INITIALIZE MOVENET DETECTOR
// =============================================

async function initPoseDetector(options = {}) {

  if (poseDetector) {
    return poseDetector;
  }

  if (poseDetectorPromise) {
    return poseDetectorPromise;
  }

  if (
    typeof poseDetection === "undefined" ||
    typeof poseDetection.createDetector !== "function"
  ) {

    throw new Error(
      "Pose detection library is not loaded."
    );

  }

  poseDetectorPromise = (async () => {

    await initializeTensorFlowBackend();

    const modelType =
      options.modelType ||
      DEFAULT_MODEL_TYPE;

    const modelUrl =
      window.BOWLING_MODEL_URL ||
      "./models/movenet/model.json";

    const detector =
      await poseDetection.createDetector(
        poseDetection.SupportedModels.MoveNet,
        {
          modelType,
          modelUrl
        }
      );

    poseDetector = detector;

    console.log(
      "Bowling Performance Pro: " +
      "Offline MoveNet detector initialized."
    );

    return poseDetector;

  })().catch(error => {

    poseDetectorPromise = null;

    console.error(
      "MoveNet initialization failed:",
      error
    );

    throw error;

  });

  return poseDetectorPromise;
}


// =============================================
// ESTIMATE BODY KEYPOINTS
// =============================================

async function estimatePoseKeypoints(
  source,
  options = {}
) {

  if (!source) {
    return [];
  }

  const detector =
    await initPoseDetector(options);

  try {

    const poses =
      await detector.estimatePoses(
        source,
        {
          flipHorizontal:
            Boolean(options.flipHorizontal)
        }
      );

    if (
      !Array.isArray(poses) ||
      !poses.length ||
      !poses[0] ||
      !Array.isArray(poses[0].keypoints)
    ) {

      return [];

    }

    return poses[0].keypoints;

  } catch (error) {

    console.error(
      "Pose estimation failed:",
        error
    );

     return [];

  }

}


// =============================================
// GLOBAL EXPORTS
// =============================================

window.initPoseDetector =
  initPoseDetector;

window.estimatePoseKeypoints =
  estimatePoseKeypoints;


// =============================================
// POSE TRACKER STATUS
// =============================================

window.bowlingPoseTrackerReady = true;

console.log(
  "Bowling Performance Pro: " +
  "Pose tracker script loaded."
);


// =============================================
// END OF POSETRACKER.JS
// =============================================