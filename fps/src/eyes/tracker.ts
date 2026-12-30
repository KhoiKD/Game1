import engineUrl from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import type { EyeReading } from './reading';

export type ToWorker = { kind: 'load'; engine: ArrayBuffer; model: ArrayBuffer } | { kind: 'picture'; picture: ImageBitmap; time: number };
export type FromWorker = { kind: 'ready' } | { kind: 'failed'; message: string } | { kind: 'reading'; time: number; reading: EyeReading | null; took: number };

/** Why the eyes cannot be followed, in words a player can act on. */
export class EyeError extends Error {}

const MODEL_URL = 'eyes/face_landmarker.task';

/** Reads one of the page's own files. Hosts that only hand out unknown types as downloads get a text copy, zipped. */
async function own(url: string, name: string): Promise<ArrayBuffer> {
  const asText = import.meta.env.VITE_ART_JSON === '1';
  const response = await fetch(asText ? `eyes/${name}.json` : url);
  if (!response.ok) throw new EyeError('The eye tracker did not finish loading. Check your connection and try again.');
  if (!asText) return response.arrayBuffer();
  const text = atob(((await response.json()) as string[]).join(''));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/**
 * The webcam and the face finder behind it. The camera runs only between
 * `start` and `stop`. Each picture goes to a worker in this page, becomes a few
 * numbers, and is thrown away: none is stored or sent anywhere.
 */
export class EyeTracker {
  readonly video = document.createElement('video');
  /** Called with each reading and when its picture was taken. Null when no face was found. */
  onReading: (reading: EyeReading | null, time: number) => void = () => {};
  /** Called when the camera stops by itself, for instance because it was unplugged. */
  onLost: () => void = () => {};
  /** While true the camera stays on but nothing is read, to spare the processor behind menus. */
  resting = false;
  /** Pictures read each second, and how long after the picture was taken the reading arrives, in milliseconds. */
  rate = 0;
  delay = 0;
  private worker: Worker | null = null;
  private loading: Promise<void> | null = null;
  private stream: MediaStream | null = null;
  private busy = false;
  private lastAt = 0;

  constructor() {
    this.video.muted = true;
    this.video.playsInline = true;
    // Browsers pause a video that is taken out of the page, as happens when the preview closes.
    this.video.addEventListener('pause', () => {
      if (this.stream) void this.video.play().catch(() => {});
    });
  }

  get running(): boolean {
    return this.stream !== null;
  }

  /** Asks for the camera, so call it from a click. Throws an `EyeError` with what went wrong. */
  async start(): Promise<void> {
    if (this.stream) return;
    const media = navigator.mediaDevices as MediaDevices | undefined;
    if (!media?.getUserMedia) throw new EyeError('This page cannot reach a camera here. Open it in Chrome, Edge, or Safari on a computer.');
    let stream: MediaStream;
    try {
      // Speed matters more than sharpness: 60 pictures a second halves the wait between a glance and the turn.
      stream = await media.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new EyeError('No camera was found. Plug one in and try again.');
      if (name === 'NotReadableError') throw new EyeError('Another app is using the camera. Close it and try again.');
      throw new EyeError('The camera was not allowed. Allow it for this page, then try again. If you just allowed it, the page may need to reload first.');
    }
    this.stream = stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (this.stream !== stream) return;
      this.stop();
      this.onLost();
    });
    this.video.srcObject = stream;
    try {
      await this.video.play();
      await (this.loading ??= this.load());
    } catch (error) {
      this.loading = null;
      this.stop();
      throw error instanceof EyeError ? error : new EyeError(`The eye tracker could not start in this browser. ${error instanceof Error ? error.message : ''}`.trim());
    }
    if (this.stream === stream) this.follow(stream);
  }

  stop(): void {
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.video.srcObject = null;
    this.busy = false;
    this.rate = 0;
  }

  private async load(): Promise<void> {
    const [engine, model] = await Promise.all([own(engineUrl, 'engine'), own(MODEL_URL, 'model')]);
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    await new Promise<void>((done, fail) => {
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.kind === 'ready') done();
        else if (data.kind === 'failed') fail(new Error(data.message));
      };
      worker.onerror = (event) => fail(new Error(event.message || 'Its worker did not load.'));
      worker.postMessage({ kind: 'load', engine, model } satisfies ToWorker, [engine, model]);
    });
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      this.busy = false;
      if (data.kind !== 'reading' || !this.stream) return;
      const now = performance.now();
      const gap = now - this.lastAt;
      this.lastAt = now;
      if (gap < 1000) this.rate += (1000 / Math.max(1, gap) - this.rate) * 0.1;
      this.delay += (now - data.time - this.delay) * 0.1;
      this.onReading(data.reading, data.time);
    };
    this.worker = worker;
  }

  /** Sends each new picture on as it arrives. One that comes while the last is still being read is skipped, so readings are never old. */
  private follow(stream: MediaStream): void {
    const { video } = this;
    const send = async (time: number): Promise<void> => {
      if (this.busy || this.resting || !video.videoWidth) return;
      this.busy = true;
      try {
        const picture = await createImageBitmap(video);
        if (this.stream !== stream) picture.close();
        else this.worker!.postMessage({ kind: 'picture', picture, time } satisfies ToWorker, [picture]);
      } catch {
        this.busy = false; // The camera was between pictures. The next one will do.
      }
    };
    if ('requestVideoFrameCallback' in video) {
      const next: VideoFrameRequestCallback = (now, about) => {
        if (this.stream !== stream) return;
        video.requestVideoFrameCallback(next);
        // Some browsers say when the picture was taken. Otherwise allow for the time a camera usually needs.
        const taken = about.captureTime;
        void send(taken !== undefined && now - taken >= 0 && now - taken < 400 ? taken : now - 30);
      };
      video.requestVideoFrameCallback(next);
      return;
    }
    let shown = -1;
    const poll = (): void => {
      if (this.stream !== stream) return;
      requestAnimationFrame(poll);
      const { currentTime } = this.video;
      if (currentTime === shown) return;
      shown = currentTime;
      void send(performance.now() - 30);
    };
    poll();
  }
}
