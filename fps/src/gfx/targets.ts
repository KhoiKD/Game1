import * as THREE from 'three';
import type { Disc } from '../game/range';

/** Rings on fired clay, with a bright seed in the middle for the eye to settle on. */
function face(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const ring = (r: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.fill();
  };
  ctx.fillStyle = '#efe4cf';
  ctx.fillRect(0, 0, 256, 256);
  ring(100, '#26343a');
  ring(74, '#efe4cf');
  ring(48, '#26343a');
  ring(20, '#fffbe8');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Draws the practice target that is up: it springs open, turns to face the player, and is gone when hit. */
export class Targets {
  readonly group = new THREE.Group();
  private readonly plate = new THREE.Group();

  constructor() {
    const map = face();
    const front = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.5, roughness: 0.7 }));
    front.position.z = 0.07;
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2a20, roughness: 0.85 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.09, 10, 56), wood);
    const back = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.9, 0.12, 40), wood);
    back.rotation.x = Math.PI / 2;
    this.plate.add(front, rim, back);
    const thorn = new THREE.ConeGeometry(0.075, 0.3, 7);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const spike = new THREE.Mesh(thorn, wood);
      spike.position.set(Math.cos(a) * 1.18, Math.sin(a) * 1.18, 0);
      spike.rotation.z = a - Math.PI / 2 - 0.5;
      this.plate.add(spike);
    }
    this.plate.traverse((part) => (part.castShadow = part instanceof THREE.Mesh));
    this.group.add(this.plate);
    this.plate.scale.setScalar(1e-3);
  }

  update(disc: Disc | null, now: number, eye: THREE.Vector3): void {
    this.plate.visible = disc !== null;
    if (!disc) return;
    const t = Math.min(1, (now - disc.upAt) / 190);
    const spring = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
    this.plate.scale.setScalar(Math.max(1e-3, disc.radius * spring));
    this.plate.position.set(disc.x, disc.y, disc.z);
    this.plate.lookAt(eye);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.geometry.dispose();
      const material = part.material as THREE.MeshStandardMaterial;
      material.map?.dispose();
      material.dispose();
    });
  }
}
