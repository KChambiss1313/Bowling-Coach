// Bowling Performance Pro
// Offline MoveNet Pose Tracker

let poseDetector = null;
let poseDetectorPromise = null;

const DEFAULT_MODEL_TYPE = "SinglePose.Lightning";
async function initPoseDetector(options = {}) {

  if (poseDetector) return poseDetector;

  if (poseDetectorPromise) return poseDetectorPromise;

  if (
    typeof poseDetection === "undefined" ||
    !poseDetection.createDetector
  ) {
    throw new Error(
      "Pose detection library is not loaded."
     );
  }
  await tf.setBackend("webgl");
  await tf.ready();

  const modelType =
    options.modelType || DEFAULT_MODEL_TYPE;

  const modelUrl =
    window.BOWLING_MODEL_URL ||
    "./models/movenet/model.json";

  poseDetectorPromise = poseDetection.createDetector(
    poseDetection.SupportedModels.MoveNet,
    {
      modelType,
      modelUrl
    }
  ).then(detector => {

    poseDetector = detector;

    console.log(
      "Offline MoveNet detector initialized"
    );

    return detector;

  }).catch(error => {

    poseDetectorPromise = null;

    console.error(
      "MoveNet initialization failed:",
      error
    );

    throw error;
  });

  return poseDetectorPromise;
}

async function estimatePoseKeypoints(source, options = {}) {

  if (!source) return [];

  const detector = await initPoseDetector(options);

  const poses = await detector.estimatePoses(
    source,
    {
      flipHorizontal:
        Boolean(options.flipHorizontal)
    }
  );

  if (
    !Array.isArray(poses) ||
    !poses[0] ||
    !Array.isArray(poses[0].keypoints)
  ) {
    return [];
  }

  return poses[0].keypoints;
}

window.initPoseDetector = initPoseDetector;
window.estimatePoseKeypoints = estimatePoseKeypoints;