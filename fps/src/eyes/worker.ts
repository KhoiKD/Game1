import createEngine from '@mediapipe/tasks-vision/vision_wasm_module_internal.js';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { readEyes } from './reading';
import type { FromWorker, ToWorker } from './tracker';

/**
 * Finds the face in each camera picture, away from the game so neither slows
 * the other. Pictures come in, numbers go out, and nothing else leaves.
 */
const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  ModuleFactory: unknown;
  fetch: typeof fetch;
  XMLHttpRequest: unknown;
  WebSocket: unknown;
};

// The library reports how it is used to Google unless it is stopped. Here it cannot reach the network at all: the only
// thing it may "fetch" is its own engine, which the game has already loaded and handed over.
const ENGINE = 'engine.wasm';
let engine: ArrayBuffer | null = null;
scope.fetch = async (what) => {
  if (String(what) !== ENGINE || !engine) throw new TypeError('The eye tracker has no network access.');
  return new Response(engine, { headers: { 'Content-Type': 'application/wasm' } });
};
scope.XMLHttpRequest = scope.WebSocket = undefined;

let finder: FaceLandmarker | null = null;
let lastTime = 0;

async function load(message: Extract<ToWorker, { kind: 'load' }>): Promise<void> {
  engine = message.engine;
  scope.ModuleFactory = createEngine;
  finder = await FaceLandmarker.createFromOptions(
    { wasmLoaderPath: '', wasmBinaryPath: ENGINE },
    {
      baseOptions: { modelAssetBuffer: new Uint8Array(message.model), delegate: 'CPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    },
  );
  engine = null;
  scope.postMessage({ kind: 'ready' });
}

function look(message: Extract<ToWorker, { kind: 'picture' }>): void {
  const { picture, time } = message;
  const { width, height } = picture;
  const began = performance.now();
  // Times must rise for the tracker to follow a face from one picture to the next.
  lastTime = Math.max(lastTime + 1, Math.round(time));
  const found = finder!.detectForVideo(picture, lastTime);
  picture.close();
  const points = found.faceLandmarks[0];
  const matrix = found.facialTransformationMatrixes[0];
  const shapes = new Map(found.faceBlendshapes[0]?.categories.map((c) => [c.categoryName, c.score]));
  const reading = points && matrix ? readEyes(points, matrix.data, shapes, width, height) : null;
  scope.postMessage({ kind: 'reading', time, reading, took: performance.now() - began });
}

scope.onmessage = ({ data }) => {
  const failed = (error: unknown): void => scope.postMessage({ kind: 'failed', message: error instanceof Error ? error.message : String(error) });
  if (data.kind === 'load') load(data).catch(failed);
  else if (finder) {
    try {
      look(data);
    } catch (error) {
      failed(error);
    }
  } else data.picture.close();
};
