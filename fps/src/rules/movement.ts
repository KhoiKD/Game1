import { PLAYER } from '../tuning';
import { EDGE, type World } from './collision';

/** The player's body: running, sprinting, sliding, and a second jump in the air. Pure per step. */
export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  jumpsUsed: number;
  airTime: number;
  /** 0 standing, 1 crouched; eases between them. */
  crouch: number;
  slideLeft: number;
  slideWait: number;
  sprinting: boolean;
  /** Speed is forced along (vx, vz) while a dash runs. */
  dashLeft: number;
}

export interface MoveInput {
  /** -1 to 1, relative to where the player looks. */
  forward: number;
  right: number;
  yaw: number;
  jump: boolean;
  jumpHeld: boolean;
  sprint: boolean;
  crouch: boolean;
  crouchPressed: boolean;
  aiming: boolean;
  speedMult: number;
}

export interface MoveEvents {
  jumped: 0 | 1 | 2;
  landed: number;
  slid: boolean;
}

export function createBody(x: number, y: number, z: number): Body {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, jumpsUsed: 0, airTime: 0, crouch: 0, slideLeft: 0, slideWait: 0, sprinting: false, dashLeft: 0 };
}

export function eyeHeight(body: Body): number {
  return PLAYER.eye + (PLAYER.eyeCrouched - PLAYER.eye) * body.crouch;
}

export function stepBody(body: Body, input: MoveInput, world: World, dt: number): { body: Body; events: MoveEvents } {
  const b = { ...body };
  const events: MoveEvents = { jumped: 0, landed: 0, slid: false };
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  let wx = -sin * input.forward + cos * input.right;
  let wz = -cos * input.forward - sin * input.right;
  const wish = Math.hypot(wx, wz);
  if (wish > 1) {
    wx /= wish;
    wz /= wish;
  }

  b.slideWait = Math.max(0, b.slideWait - dt);
  const speedNow = Math.hypot(b.vx, b.vz);
  b.sprinting = input.sprint && input.forward > 0.1 && !input.aiming && b.slideLeft <= 0 && !(input.crouch && b.grounded);
  if (input.crouchPressed && b.grounded && b.slideLeft <= 0 && b.slideWait <= 0 && speedNow > PLAYER.walk * 1.05) {
    const boost = PLAYER.slideSpeed * input.speedMult;
    b.vx = (b.vx / speedNow) * boost;
    b.vz = (b.vz / speedNow) * boost;
    b.slideLeft = PLAYER.slideS;
    events.slid = true;
  }

  if (b.dashLeft > 0) {
    b.dashLeft = Math.max(0, b.dashLeft - dt);
    if (b.dashLeft === 0) {
      b.vx *= 0.25;
      b.vz *= 0.25;
    }
  } else if (b.slideLeft > 0) {
    b.slideLeft -= dt;
    const drag = Math.exp(-1.3 * dt);
    b.vx *= drag;
    b.vz *= drag;
    if (b.slideLeft <= 0 || !b.grounded || !input.crouch) {
      b.slideLeft = 0;
      b.slideWait = PLAYER.slideCooldownS;
    }
  } else {
    const mode = b.sprinting ? PLAYER.sprint : PLAYER.walk;
    const slowed = (input.aiming ? PLAYER.aimMult : 1) * (b.crouch > 0.5 && b.grounded ? PLAYER.crouchMult : 1);
    const target = mode * slowed * input.speedMult;
    const accel = (b.grounded ? PLAYER.accelGround : PLAYER.accelAir) * dt;
    const dx = wx * target - b.vx;
    const dz = wz * target - b.vz;
    const gap = Math.hypot(dx, dz);
    // In the air with no keys held, momentum carries on.
    if (gap > 0 && (b.grounded || wish > 0.05)) {
      const change = Math.min(gap, accel);
      b.vx += (dx / gap) * change;
      b.vz += (dz / gap) * change;
    }
  }

  const crouched = (input.crouch && b.grounded) || b.slideLeft > 0;
  b.crouch += ((crouched ? 1 : 0) - b.crouch) * Math.min(1, dt * 14);

  if (b.grounded) {
    b.airTime = 0;
    b.jumpsUsed = 0;
  } else {
    b.airTime += dt;
    if (b.airTime > PLAYER.coyoteS && b.jumpsUsed === 0) b.jumpsUsed = 1;
  }
  if (input.jump && b.jumpsUsed < PLAYER.jumps) {
    b.jumpsUsed += 1;
    b.vy = PLAYER.jump * (b.jumpsUsed === 2 ? 0.98 : 1);
    if (b.jumpsUsed === 2 && wish > 0.05) {
      // The second jump can change direction.
      const speed = Math.max(PLAYER.walk, Math.hypot(b.vx, b.vz));
      b.vx = b.vx * 0.35 + wx * speed * 0.65;
      b.vz = b.vz * 0.35 + wz * speed * 0.65;
    }
    b.grounded = false;
    b.slideLeft = 0;
    b.airTime = PLAYER.coyoteS + dt;
    events.jumped = b.jumpsUsed as 1 | 2;
  }

  const lift = b.vy > 0 && !input.jumpHeld ? 1.7 : 1;
  b.vy = b.dashLeft > 0 ? 0 : Math.max(-38, b.vy - PLAYER.gravity * lift * dt);

  // Sideways, then out of anything solid. Ground too steep to climb turns the move aside.
  const fromHeight = world.field.height(b.x, b.z);
  let nx = b.x + b.vx * dt;
  let nz = b.z + b.vz * dt;
  const slope = world.slopeAt(nx, nz);
  const toHeight = world.field.height(nx, nz);
  if (slope.ny < PLAYER.minGroundUp && toHeight > fromHeight && b.y < toHeight + 0.3) {
    const length = Math.hypot(slope.nx, slope.nz) || 1;
    const ux = slope.nx / length;
    const uz = slope.nz / length;
    const into = b.vx * ux + b.vz * uz;
    if (into < 0) {
      b.vx -= ux * into;
      b.vz -= uz * into;
    }
    nx = b.x + b.vx * dt;
    nz = b.z + b.vz * dt;
    if (world.field.height(nx, nz) > fromHeight + 0.02) {
      nx = b.x + ux * 1.5 * dt;
      nz = b.z + uz * 1.5 * dt;
    }
  }
  // The cliffs have ledges, but no way up: past the edge, only moves back toward the valley count.
  const { field } = world;
  if (field.beyond) {
    const out = field.beyond(nx, nz);
    if (out > EDGE && out > field.beyond(b.x, b.z)) {
      const gx = field.beyond(nx + 0.5, nz) - field.beyond(nx - 0.5, nz);
      const gz = field.beyond(nx, nz + 0.5) - field.beyond(nx, nz - 0.5);
      const length = Math.hypot(gx, gz) || 1;
      const into = Math.max(0, (b.vx * gx + b.vz * gz) / length);
      b.vx -= (gx / length) * into;
      b.vz -= (gz / length) * into;
      nx = b.x + b.vx * dt - (gx / length) * 0.02;
      nz = b.z + b.vz * dt - (gz / length) * 0.02;
    }
  }
  const height = PLAYER.height - (PLAYER.eye - PLAYER.eyeCrouched) * b.crouch;
  const step = b.grounded ? PLAYER.stepUp : 0.12;
  const pushed = world.pushOut(nx, nz, b.y, b.y + height, PLAYER.radius, step);
  if (pushed.hit) {
    b.vx = (pushed.x - b.x) / dt;
    b.vz = (pushed.z - b.z) / dt;
    const limit = PLAYER.slideSpeed * 1.3 * input.speedMult;
    const speed = Math.hypot(b.vx, b.vz);
    if (speed > limit && b.dashLeft <= 0) {
      b.vx *= limit / speed;
      b.vz *= limit / speed;
    }
  }
  b.x = pushed.x;
  b.z = pushed.z;

  // Then up or down.
  const ground = world.groundAt(b.x, b.z, b.y, PLAYER.radius, step);
  let ny = b.y + b.vy * dt;
  if (b.vy > 0) {
    const ceiling = world.ceilingAt(b.x, b.z, b.y + height, PLAYER.radius);
    if (ny + height > ceiling) {
      ny = Math.max(b.y, ceiling - height);
      b.vy = 0;
    }
  }
  const stick = b.grounded && b.vy <= 0 ? 0.45 : 0; // Keeps feet down when running downhill.
  if (ny <= ground + stick && b.vy <= 0) {
    if (!b.grounded) events.landed = -b.vy;
    ny = ground;
    b.vy = 0;
    b.grounded = true;
  } else {
    b.grounded = false;
  }
  b.y = Math.max(ny, world.field.height(b.x, b.z));
  return { body: b, events };
}
