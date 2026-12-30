/**
 * Turns the points a face tracker finds into the few numbers aiming needs:
 * where the head is, which way it faces, and how far each eye is turned in it.
 * Lengths are centimetres and angles radians, as seen from the camera: x to the
 * right of the picture, y up, and z out toward the camera, which sits at zero.
 */
export interface EyeReading {
  /** Where the middle of the face is. `z` is negative: the face is in front of the camera. */
  headX: number;
  headY: number;
  headZ: number;
  /** The head's own axes in the camera's space: right, up, and forward. */
  right: Triple;
  up: Triple;
  forward: Triple;
  /** How far the irises sit from the middle of the eyes, as a share of the eye's width. */
  eyeX: number;
  eyeY: number;
  /** How open the eyes are, as a share of their width. */
  open: number;
  /** The tracker's own guess at how far the eyes are turned, about -1 to 1. */
  lookX: number;
  lookY: number;
  /** 0 open, 1 shut. */
  blink: number;
}
export type Triple = readonly [number, number, number];

export interface Point {
  x: number;
  y: number;
}

/** Numbers of the points used, for the eye on the left of the picture (the person's right) and the other one. */
const EYES = [
  { outer: 33, inner: 133, upper: [159, 158, 160], lower: [145, 153, 144], iris: 468 },
  { outer: 263, inner: 362, upper: [386, 385, 387], lower: [374, 380, 373], iris: 473 },
] as const;
/** How far the iris stands out in front of the line between the corners, as a share of the eye's width. */
const STANDS_OUT = 0.16;
/**
 * The tracker assumes a camera that sees 63 degrees from top to bottom. Webcams
 * see about 43, so everything is really this much further away than it says.
 */
const DEPTH = Math.tan((63 * Math.PI) / 360) / Math.tan((43 * Math.PI) / 360);

const mean = (points: readonly Point[], ids: readonly number[]): Point => {
  let x = 0;
  let y = 0;
  for (const id of ids) {
    x += points[id]!.x;
    y += points[id]!.y;
  }
  return { x: x / ids.length, y: y / ids.length };
};

/**
 * @param points 478 face points, 0 to 1 across the picture, y down
 * @param matrix the face's position, sixteen numbers, column by column
 * @param shapes named strengths of expressions, such as `eyeBlinkLeft`
 */
export function readEyes(points: readonly Point[], matrix: readonly number[], shapes: ReadonlyMap<string, number>, width: number, height: number): EyeReading | null {
  if (points.length < 478 || matrix.length < 16) return null;
  const axis = (column: number): Triple => {
    const x = matrix[column * 4]!;
    const y = matrix[column * 4 + 1]!;
    const z = matrix[column * 4 + 2]!;
    const length = Math.hypot(x, y, z) || 1;
    return [x / length, y / length, z / length];
  };
  const right = axis(0);
  const up = axis(1);
  const forward = axis(2);
  const at = (p: Point): Point => ({ x: p.x * width, y: -p.y * height });
  // The picture shows the head's right and up axes squashed when it is turned. Undoing that gives how far the iris
  // has moved across the face itself, whichever way the head points.
  const det = right[0] * up[1] - right[1] * up[0];
  if (Math.abs(det) < 0.2) return null;
  let eyeX = 0;
  let eyeY = 0;
  let open = 0;
  for (const eye of EYES) {
    const outer = at(points[eye.outer]!);
    const inner = at(points[eye.inner]!);
    const iris = at(points[eye.iris]!);
    const across = (v: Point): Point => ({ x: (v.x * up[1] - v.y * up[0]) / det, y: (v.y * right[0] - v.x * right[1]) / det });
    const span = across({ x: inner.x - outer.x, y: inner.y - outer.y });
    const size = Math.hypot(span.x, span.y);
    if (size < 2) return null;
    const moved = across({
      x: iris.x - (inner.x + outer.x) / 2 - forward[0] * STANDS_OUT * size,
      y: iris.y - (inner.y + outer.y) / 2 - forward[1] * STANDS_OUT * size,
    });
    eyeX += moved.x / size / 2;
    eyeY += moved.y / size / 2;
    const upper = at(mean(points, eye.upper));
    const lower = at(mean(points, eye.lower));
    const gap = across({ x: upper.x - lower.x, y: upper.y - lower.y });
    open += Math.hypot(gap.x, gap.y) / size / 2;
  }
  const shape = (name: string): number => shapes.get(name) ?? 0;
  return {
    headX: matrix[12]!,
    headY: matrix[13]!,
    headZ: matrix[14]! * DEPTH,
    right,
    up,
    forward,
    eyeX,
    eyeY,
    open,
    // "In" and "out" are toward and away from the nose, so the two eyes read opposite ways.
    lookX: (shape('eyeLookOutLeft') - shape('eyeLookInLeft') + shape('eyeLookInRight') - shape('eyeLookOutRight')) / 2,
    lookY: (shape('eyeLookUpLeft') - shape('eyeLookDownLeft') + shape('eyeLookUpRight') - shape('eyeLookDownRight')) / 2,
    blink: (shape('eyeBlinkLeft') + shape('eyeBlinkRight')) / 2,
  };
}
