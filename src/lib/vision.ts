/**
 * Lazy MediaPipe detectors loaded from CDN at runtime (WASM + model files).
 * Each loader is cached and fails soft to null, so callers can simply skip
 * the analysis when a model cannot be fetched. Zero-build-cost: nothing is
 * bundled, everything downloads on first use in the browser.
 */

export type Landmark = { x: number; y: number; z: number; visibility?: number };
export type PoseDetectorLike = {
  detect: (video: HTMLVideoElement) => Promise<Landmark[] | null>;
};
export type ObjectDetection = { label: string; score: number };
export type ObjectDetectorLike = {
  detect: (video: HTMLVideoElement) => Promise<ObjectDetection[]>;
};

const MODULE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";

let visionModulePromise: Promise<any> | null = null;
let filesetPromise: Promise<any> | null = null;

function loadVisionModule(): Promise<any> {
  visionModulePromise ??= import(/* @vite-ignore */ MODULE_URL);
  return visionModulePromise;
}

function loadVisionFileset(): Promise<any> {
  filesetPromise ??= (async () => {
    const mod = await loadVisionModule();
    return mod.FilesetResolver.forVisionTasks(WASM_URL);
  })();
  return filesetPromise;
}

let poseDetectorPromise: Promise<PoseDetectorLike | null> | null = null;

export function loadPoseDetector(): Promise<PoseDetectorLike | null> {
  poseDetectorPromise ??= (async () => {
    try {
      const [mod, fileset] = await Promise.all([
        loadVisionModule(),
        loadVisionFileset(),
      ]);
      const detector = await mod.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      return {
        detect: async (video: HTMLVideoElement) => {
          const res = detector.detectForVideo(video, performance.now());
          const landmarks = res?.landmarks?.[0];
          return landmarks?.length ? landmarks : null;
        },
      };
    } catch {
      return null;
    }
  })();
  return poseDetectorPromise;
}

let objectDetectorPromise: Promise<ObjectDetectorLike | null> | null = null;

export function loadObjectDetector(): Promise<ObjectDetectorLike | null> {
  objectDetectorPromise ??= (async () => {
    try {
      const [mod, fileset] = await Promise.all([
        loadVisionModule(),
        loadVisionFileset(),
      ]);
      const detector = await mod.ObjectDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
          delegate: "CPU",
        },
        runningMode: "VIDEO",
        scoreThreshold: 0.4,
        maxResults: 10,
      });
      return {
        detect: async (video: HTMLVideoElement) => {
          const res = detector.detectForVideo(video, performance.now());
          const dets = res?.detections || [];
          return dets
            .map((d: any) => ({
              label: String(d.categories?.[0]?.categoryName || ""),
              score: Number(d.categories?.[0]?.score || 0),
            }))
            .filter((d: ObjectDetection) => d.label && d.score > 0);
        },
      };
    } catch {
      return null;
    }
  })();
  return objectDetectorPromise;
}
