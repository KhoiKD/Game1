import type { BossStats, ChargerStats, TurretStats, WalkerStats } from '../../../src/data/enemyData';
import { COMBAT, PX_PER_M } from '../tuning';
import type { Vec3 } from '../rules/collision';
import { LAST_VOLLEYS, type Foe } from './foe';
import type { Game } from './game';

/**
 * What each creature does. Every attack that can hurt has a wind-up the player
 * can see and hear, and every creature respects the statuses on it: rooted
 * creatures stay put, slowed ones wait longer, blinded ones aim wide.
 */
const m = (px: number): number => px / PX_PER_M;
const SEE = 38;

interface Sight {
  dx: number;
  dz: number;
  distance: number;
  seen: boolean;
  /** The yaw that faces the player. */
  toward: number;
}

export function think(game: Game, foe: Foe, dt: number): void {
  const now = game.now;
  const dx = game.body.x - foe.x;
  const dz = game.body.z - foe.z;
  const distance = Math.hypot(dx, dz) || 0.001;
  const sight: Sight = {
    dx: dx / distance,
    dz: dz / distance,
    distance,
    seen: distance < SEE * 1.6 && game.valley.world.clear(foe.middle, game.eye),
    toward: Math.atan2(-dx, -dz),
  };

  if (foe.mode === 'emerging') {
    if (now >= foe.until) foe.set('chase', now);
    return;
  }
  if (foe.mode === 'weakened') {
    foe.vx = foe.vz = 0;
    if (foe.isBoss) lastStand(game, foe, sight, dt);
    return;
  }
  if (foe.mode === 'idle' || foe.mode === 'dormant') {
    foe.vx = foe.vz = 0;
    if (foe.alerted || (foe.mode === 'idle' && distance < SEE && sight.seen)) {
      foe.alerted = true;
      foe.attackAt = now + 400 + Math.abs(foe.homeX * 131) % 700;
      foe.set('chase', now);
      game.alertNear(foe);
    }
    return;
  }

  if (foe.isBoss) return boss(game, foe, foe.stats as BossStats, sight, dt);
  const stats = foe.stats as WalkerStats | TurretStats | ChargerStats;
  switch (stats.behavior) {
    case 'turret':
      return turret(game, foe, stats, sight, dt);
    case 'charger':
      return charger(game, foe, stats, sight, dt);
    case 'walker':
      if (stats.creature.family === 'verdant-oak') return oak(game, foe, stats, sight, dt);
      return stalker(game, foe, stats, sight, dt);
    default:
      throw new Error(`No first-person behavior for "${String((stats as { behavior: string }).behavior)}"`);
  }
}

function turn(foe: Foe, toward: number, rate: number, dt: number): void {
  let gap = toward - foe.yaw;
  gap = Math.atan2(Math.sin(gap), Math.cos(gap));
  const step = Math.min(Math.abs(gap), rate * dt * foe.mods.speedMult);
  foe.yaw += Math.sign(gap) * step;
  foe.look += (Math.max(-0.9, Math.min(0.9, gap)) - foe.look) * Math.min(1, dt * 6);
}

function go(foe: Foe, x: number, z: number, speed: number, dt: number): void {
  const mult = foe.mods.rooted ? 0 : foe.mods.speedMult;
  const ease = Math.min(1, dt * 9);
  foe.vx += (x * speed * mult - foe.vx) * ease;
  foe.vz += (z * speed * mult - foe.vz) * ease;
}

const stop = (foe: Foe, dt: number): void => go(foe, 0, 0, 0, dt);
const wait = (foe: Foe, ms: number): number => ms * foe.mods.cooldownMult;

/** Twiglet: weaves closer, then springs with both scythes. */
function stalker(game: Game, foe: Foe, stats: WalkerStats, sight: Sight, dt: number): void {
  const now = game.now;
  const speed = m(stats.speed) * 1.25;
  switch (foe.mode) {
    case 'chase': {
      turn(foe, sight.toward, 7, dt);
      const weave = Math.sin(now / 520 + foe.homeX) * 0.85;
      const close = sight.distance < 5 ? 0.15 : 1;
      go(foe, sight.dx * close - sight.dz * weave, sight.dz * close + sight.dx * weave, speed, dt);
      if (sight.distance < 8.5 && sight.seen && now >= foe.attackAt && !foe.mods.rooted) {
        foe.set('tell', now, 480, 'pounce');
        game.telegraph(foe);
      }
      return;
    }
    case 'tell':
      turn(foe, sight.toward, 9, dt);
      stop(foe, dt);
      if (now >= foe.until) {
        const reach = Math.min(13.5, 5 + sight.distance * 1.15);
        foe.vx = sight.dx * reach;
        foe.vz = sight.dz * reach;
        foe.vy = 5.2;
        foe.airborne = true;
        foe.touched = false;
        foe.strikeAt = now;
        foe.set('act', now, 900, 'pounce');
      }
      return;
    case 'act':
      game.touch(foe, 1.5, stats.contactDamage);
      if (!foe.airborne || now >= foe.until) {
        foe.attackAt = now + wait(foe, 1700);
        foe.set('rest', now, 650);
      }
      return;
    default:
      turn(foe, sight.toward, 5, dt);
      go(foe, -sight.dx * 0.6 - sight.dz * foe.spin, -sight.dz * 0.6 + sight.dx * foe.spin, speed * 0.9, dt);
      if (now >= foe.until) foe.set('chase', now);
  }
}

/** Acornet and its elders: slow and heavy. Slams the ground up close, lobs a burning-green seed from range. */
function oak(game: Game, foe: Foe, stats: WalkerStats, sight: Sight, dt: number): void {
  const now = game.now;
  const speed = m(stats.speed) * 1.15;
  switch (foe.mode) {
    case 'chase':
      turn(foe, sight.toward, 3.2, dt);
      if (sight.distance > 3) go(foe, sight.dx, sight.dz, speed, dt);
      else stop(foe, dt);
      if (now < foe.attackAt) return;
      if (sight.distance < 5.4) {
        foe.set('tell', now, 760, 'slam');
        game.telegraph(foe);
      } else if (sight.distance < 30 && sight.distance > 9 && sight.seen) {
        foe.set('tell', now, 820, 'lob');
        game.telegraph(foe);
      }
      return;
    case 'tell':
      turn(foe, sight.toward, foe.move === 'lob' ? 4 : 1.2, dt);
      stop(foe, dt);
      if (now < foe.until) return;
      foe.strikeAt = now;
      if (foe.move === 'slam') game.shockwave(foe, 6.4 * Math.sqrt(foe.scale), 0.5, stats.contactDamage);
      else game.lob(foe, { x: foe.x - Math.sin(foe.yaw) * 0.6, y: foe.top - 0.2, z: foe.z - Math.cos(foe.yaw) * 0.6 }, 1.25, 3.1);
      foe.attackAt = now + wait(foe, foe.move === 'slam' ? 1900 : 3400);
      foe.set('rest', now, 520);
      return;
    default:
      stop(foe, dt);
      if (now >= foe.until) foe.set('chase', now);
  }
}

/** Snapsprout: rooted where it stands, spitting volleys of sparks. */
function turret(game: Game, foe: Foe, stats: TurretStats, sight: Sight, dt: number): void {
  const now = game.now;
  foe.vx = foe.vz = 0;
  switch (foe.mode) {
    case 'chase':
      turn(foe, sight.toward, 4.5, dt);
      if (now >= foe.attackAt && sight.seen && sight.distance < m(stats.range) * 1.25) {
        foe.set('tell', now, stats.telegraphMs * 1.25, 'spit');
        game.telegraph(foe);
      }
      return;
    case 'tell':
      turn(foe, sight.toward, 5, dt);
      if (now >= foe.until) {
        foe.volleysLeft = 3;
        foe.nextVolleyAt = now;
        foe.set('act', now, 2000, 'spit');
      }
      return;
    case 'act':
      turn(foe, sight.toward, 3, dt);
      if (foe.volleysLeft > 0 && now >= foe.nextVolleyAt) {
        foe.volleysLeft -= 1;
        foe.nextVolleyAt = now + 150;
        foe.strikeAt = now;
        game.spit(foe, m(stats.bulletSpeed) * COMBAT.enemyBulletSpeed, 0, 0.3);
      }
      if (foe.volleysLeft === 0) {
        foe.attackAt = now + wait(foe, stats.fireIntervalMs);
        foe.set('chase', now);
      }
      return;
    default:
      foe.set('chase', now);
  }
}

/** Sparkant: circles in, rears up, then runs straight at you. Its burning abdomen is exposed after a miss. */
function charger(game: Game, foe: Foe, stats: ChargerStats, sight: Sight, dt: number): void {
  const now = game.now;
  switch (foe.mode) {
    case 'chase': {
      turn(foe, sight.toward, 5.5, dt);
      const near = sight.distance < 9;
      const pull = near ? -0.25 : 0.9;
      go(foe, sight.dx * pull - sight.dz * foe.spin * 0.7, sight.dz * pull + sight.dx * foe.spin * 0.7, m(stats.speed) * 1.9, dt);
      if (now >= foe.attackAt && sight.distance < m(stats.range) * 1.1 && sight.seen && !foe.mods.rooted) {
        foe.set('tell', now, stats.telegraphMs * 1.15, 'charge');
        game.telegraph(foe);
      }
      return;
    }
    case 'tell':
      stop(foe, dt);
      // Commits to a line just before it goes, so a late sidestep works.
      if (foe.until - now > 140) turn(foe, sight.toward, 7, dt);
      if (now >= foe.until) {
        foe.touched = false;
        foe.strikeAt = now;
        foe.set('act', now, stats.chargeMs * 1.35, 'charge');
      }
      return;
    case 'act': {
      const speed = m(stats.chargeSpeed) * 0.72 * foe.mods.speedMult * (foe.mods.rooted ? 0 : 1);
      foe.vx = -Math.sin(foe.yaw) * speed;
      foe.vz = -Math.cos(foe.yaw) * speed;
      game.touch(foe, 1.35, stats.contactDamage);
      if (now >= foe.until || foe.touched) {
        foe.attackAt = now + wait(foe, stats.restMs + 900);
        foe.set('rest', now, wait(foe, stats.restMs));
      }
      return;
    }
    default:
      stop(foe, dt);
      if (now >= foe.until) {
        foe.spin *= -1;
        foe.set('chase', now);
      }
  }
}

/** Komodrake: fans of fire, a bite up close, and from half health a leap that shakes the arena. */
function boss(game: Game, foe: Foe, stats: BossStats, sight: Sight, dt: number): void {
  const now = game.now;
  const fraction = foe.hp / foe.maxHp;
  const phase = Math.max(0, stats.phases.findIndex((p) => fraction > p.untilHpFraction));
  if (phase > foe.phase) {
    foe.phase = phase;
    game.events.emit('bossPhase', { phase });
    foe.set('tell', now, 1100, 'leap');
    game.telegraph(foe);
    return;
  }
  const rules = stats.phases[foe.phase]!;
  switch (foe.mode) {
    case 'chase': {
      turn(foe, sight.toward, 1.7 + foe.phase * 0.5, dt);
      const want = 13;
      const pull = sight.distance > want + 3 ? 1 : sight.distance < want - 6 ? -0.5 : 0;
      go(foe, sight.dx * pull - sight.dz * foe.spin * 0.45, sight.dz * pull + sight.dx * foe.spin * 0.45, 3.6 + foe.phase * 1.2, dt);
      if (now < foe.attackAt) return;
      foe.attacks += 1;
      if (sight.distance < 7) foe.set('tell', now, stats.telegraphMs, 'bite');
      else if (rules.hop && foe.attacks % 3 === 0) foe.set('tell', now, 800, 'leap');
      else foe.set('tell', now, stats.telegraphMs * 1.2, 'volley');
      game.telegraph(foe);
      return;
    }
    case 'tell':
      stop(foe, dt);
      turn(foe, sight.toward, foe.move === 'bite' ? 2 : 3, dt);
      if (now < foe.until) return;
      foe.strikeAt = now;
      if (foe.move === 'leap') {
        // Lands where the player is standing now, which is a good reason to move.
        const seconds = 1.05;
        const reach = Math.max(0, sight.distance - 1.5);
        foe.vx = (sight.dx * reach) / seconds;
        foe.vz = (sight.dz * reach) / seconds;
        foe.vy = (COMBAT.gravity * 1.4 * seconds) / 2;
        foe.airborne = true;
        foe.touched = false;
        foe.set('act', now, 2400, 'leap');
      } else if (foe.move === 'bite') {
        game.swipe(foe, 7.6, 2);
        foe.spin *= -1;
        foe.attackAt = now + wait(foe, rules.cooldownMs);
        foe.set('rest', now, 550);
      } else {
        foe.volleysLeft = 2 + foe.phase;
        foe.nextVolleyAt = now;
        foe.set('act', now, 3000, 'volley');
      }
      return;
    case 'act':
      if (foe.move === 'leap') {
        if (!foe.airborne) {
          game.shockwave(foe, 17, 1.15, 2);
          foe.attackAt = now + wait(foe, rules.cooldownMs + 300);
          foe.set('rest', now, 850);
        }
        return;
      }
      stop(foe, dt);
      turn(foe, sight.toward, 1.8, dt);
      if (foe.volleysLeft > 0 && now >= foe.nextVolleyAt) volley(game, foe, rules.bullets, rules.spreadDeg, stats);
      if (foe.volleysLeft === 0) {
        foe.spin = Math.sin(now) > 0 ? 1 : -1;
        foe.attackAt = now + wait(foe, rules.cooldownMs);
        foe.set('chase', now);
      }
      return;
    default:
      stop(foe, dt);
      if (now >= foe.until) foe.set('chase', now);
  }
}

function volley(game: Game, foe: Foe, bullets: number, spreadDeg: number, stats: BossStats): void {
  foe.volleysLeft -= 1;
  foe.nextVolleyAt = game.now + 260;
  foe.strikeAt = game.now;
  // Every second fan is shifted by half a gap, so standing between two shots does not work twice.
  const shift = foe.volleysLeft % 2 === 0 ? 0 : 0.5;
  for (let i = 0; i < bullets; i++) {
    const angle = (((i - (bullets - 1) / 2 + shift) * spreadDeg * 0.62) * Math.PI) / 180;
    game.spit(foe, m(stats.bulletSpeed) * COMBAT.enemyBulletSpeed, angle, i === Math.floor(bullets / 2) ? 0.35 : 0);
  }
}

/** Weakened, the boss still has one volley left. Binding it means dodging that first. */
function lastStand(game: Game, foe: Foe, sight: Sight, dt: number): void {
  const now = game.now;
  const stats = foe.stats as BossStats;
  if (foe.volleysLeft === -1) return;
  if (!foe.stoodUp) {
    if (now - foe.since < 350) return;
    foe.stoodUp = true;
    foe.stance = 'volley';
    foe.volleysLeft = LAST_VOLLEYS;
    foe.nextVolleyAt = now + 520;
    game.telegraph(foe);
  }
  turn(foe, sight.toward, 3, dt);
  if (now < foe.nextVolleyAt) return;
  const last = stats.phases[stats.phases.length - 1]!;
  volley(game, foe, last.bullets, last.spreadDeg, stats);
  if (foe.volleysLeft === 0) {
    foe.volleysLeft = -1;
    foe.stoodUp = false;
  }
}

export function aimAt(game: Game, from: Vec3, speed: number, lead: number, error: number): { x: number; y: number; z: number } {
  const target = game.eye;
  const time = Math.hypot(target.x - from.x, target.z - from.z) / speed;
  const x = target.x + game.body.vx * time * lead - from.x;
  const y = target.y - 0.35 - from.y;
  const z = target.z + game.body.vz * time * lead - from.z;
  const length = Math.hypot(x, y, z) || 1;
  const c = Math.cos(error);
  const s = Math.sin(error);
  return { x: ((x * c + z * s) / length) * speed, y: (y / length) * speed, z: ((-x * s + z * c) / length) * speed };
}
