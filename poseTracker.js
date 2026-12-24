let poseDetector = null;
let poseDetectorPromise = null;

const DEFAULT_MODEL_TYPE =
  typeof poseDetection !== "undefined" &&
  poseDetection.movenet &&
  poseDetection.movenet.modelType
    ? poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING
    : "Lightning";

/**
 * Initializes and caches the TensorFlow.js MoveNet detector.
 * @param {Object} [options]
 * @param {string} [options.modelType] - MoveNet model type override
 * @returns {Promise<Object>}
 */
async function initPoseDetector(options = {}) {
  if (poseDetector) return poseDetector;
  if (poseDetectorPromise) return poseDetectorPromise;

  if (typeof poseDetection === "undefined" || !poseDetection.createDetector) {
    throw new Error("TensorFlow.js pose-detection library is not loaded.");
  }

  const modelType = options.modelType || DEFAULT_MODEL_TYPE;

  poseDetectorPromise = (async () => {
    const detector = await poseDetection.createDetector(
      poseDetection.SupportedModels.MoveNet,
      { modelType }
    );
    poseDetector = detector;
    return detector;
  })().catch(err => {
    poseDetectorPromise = null;
    console.error("Failed to initialize MoveNet detector:", err);
    throw err;
  });

  return poseDetectorPromise;
}

/**
 * Estimates MoveNet keypoints on a video, canvas, or image element.
 * Returns an array of `{ name, x, y, score }` objects.
 * @param {HTMLVideoElement|HTMLCanvasElement|HTMLImageElement} source
 * @param {Object} [options]
 * @param {boolean} [options.flipHorizontal=false]
 * @param {string} [options.modelType]
 * @returns {Promise<Array<{ name: string, x: number, y: number, score: number }>>}
 */
async function estimatePoseKeypoints(source, options = {}) {
  if (!source) return [];

  const detector = await initPoseDetector({ modelType: options.modelType });
  const poses = await detector.estimatePoses(source, {
    flipHorizontal: Boolean(options.flipHorizontal)
  });

  if (!Array.isArray(poses) || !poses[0] || !Array.isArray(poses[0].keypoints)) {
    return [];
  }

  return poses[0].keypoints;
}

window.initPoseDetector = initPoseDetector;
window.estimatePoseKeypoints = estimatePoseKeypoints;