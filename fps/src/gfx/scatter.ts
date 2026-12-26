import * as THREE from 'three';

export interface Spot {
  at: THREE.Vector3;
  matrix: THREE.Matrix4;
}

export interface Kind {
  near: readonly (readonly [THREE.BufferGeometry, THREE.Material])[];
  far: readonly (readonly [THREE.BufferGeometry, THREE.Material])[] | null;
  /** Used past `middle` metres, if there is one. */
  low?: readonly (readonly [THREE.BufferGeometry, THREE.Material])[];
  middle?: number;
  /** The simple shape that throws the shadow, and how far from the camera a copy may stand and still throw one. */
  caster?: readonly THREE.BufferGeometry[];
  cast?: number;
  /** Times the detail setting's near distance. */
  reach: number;
  /** Past this many metres nothing is drawn. */
  limit: number;
}

/** For copies that exist only to throw a shadow. */
export const shadowOnly = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

/** Many copies of one plant: full models close to the camera, simpler ones further off, none past the limit. */
export class Scatter {
  private readonly near: THREE.InstancedMesh[];
  private readonly far: THREE.InstancedMesh[];
  private readonly low: THREE.InstancedMesh[];
  private readonly casters: THREE.InstancedMesh[];
  share = 1;

  constructor(parent: THREE.Object3D, private readonly kind: Kind, private readonly spots: readonly Spot[]) {
    const make = (parts: Kind['near'] | null | undefined): THREE.InstancedMesh[] => (parts ?? []).map(([geometry, material]) => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, spots.length));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      parent.add(mesh);
      return mesh;
    });
    this.near = make(kind.near);
    this.far = make(kind.far);
    this.low = make(kind.low);
    this.casters = make(kind.caster?.map((g) => [g, shadowOnly] as const));
    for (const mesh of this.casters) {
      // Drawn into the shadow map only: the picture itself gets no copies, and the close-up cascade only near ones.
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.onBeforeRender = () => (mesh.count = 0);
      mesh.onAfterRender = () => (mesh.count = mesh.userData.all as number);
      mesh.onBeforeShadow = (_r, _o, _c, light) => {
        const wide = (light as THREE.OrthographicCamera).right > 60;
        mesh.count = (wide ? mesh.userData.all : mesh.userData.close) as number;
      };
      mesh.onAfterShadow = () => (mesh.count = mesh.userData.all as number);
    }
  }

  sort(eye: THREE.Vector3, ahead: THREE.Vector3, near: number): void {
    const { kind, spots } = this;
    const reach = near * kind.reach;
    const middle = kind.middle ?? Infinity;
    const cast = kind.cast ?? 0;
    const n = { near: 0, far: 0, low: 0, all: 0, close: 0 };
    const put = (meshes: THREE.InstancedMesh[], at: number, m: THREE.Matrix4): number => {
      for (const mesh of meshes) mesh.setMatrixAt(at, m);
      return at + 1;
    };
    const later: Spot[] = [];
    for (let i = 0; i < spots.length; i++) {
      // Drops an even spread of copies when fewer are wanted.
      if ((i * 0.618034) % 1 > this.share) continue;
      const spot = spots[i]!;
      const dx = spot.at.x - eye.x;
      const dz = spot.at.z - eye.z;
      const away = Math.hypot(dx, dz);
      if (away > kind.limit) continue;
      // Copies that shade the ground nearby go first in the list, so the close-up shadow can stop after them.
      if (away < cast) {
        if (away < 48) n.all = put(this.casters, n.all, spot.matrix);
        else later.push(spot);
      }
      if (away > 14 && dx * ahead.x + dz * ahead.z < away * 0.05) continue;
      if (away < reach || !kind.far) n.near = put(this.near, n.near, spot.matrix);
      else if (away < middle || !kind.low) n.far = put(this.far, n.far, spot.matrix);
      else n.low = put(this.low, n.low, spot.matrix);
    }
    n.close = n.all;
    for (const spot of later) n.all = put(this.casters, n.all, spot.matrix);
    for (const [meshes, count] of [[this.near, n.near], [this.far, n.far], [this.low, n.low], [this.casters, n.all]] as const) {
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.userData.all = n.all;
        mesh.userData.close = n.close;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
