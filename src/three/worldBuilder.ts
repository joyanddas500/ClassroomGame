import * as THREE from 'three';
import type { CritterItem, CritterKind } from '../types/room.ts';
import {
  createControlPanelTexture,
  createRoomFloorTileTexture,
  createRoomWallTileTexture,
  createSeniorBoardTexture,
} from './proceduralTextures.ts';

export const ROOM_HALF_W = 19;
export const ROOM_HALF_D = 16;
export const ROOM_HEIGHT = 11.2;
export const PLAZA_RADIUS = 18;
export const STAGE_RADIUS = 3.5;
export const STAGE_HEIGHT = 0;

export interface DeskCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

// Student desks arranged on left & right wings + front Senior desk so center floor stays wide open
export const DESK_COLLIDERS: DeskCollider[] = [
  // Left wing (6 student desks)
  ...[ -13.4, -9.4 ].flatMap((x) =>
    [ -5.5, 0.2, 5.9 ].map((z) => ({
      minX: x - 0.72,
      maxX: x + 0.72,
      minZ: z - 0.42,
      maxZ: z + 0.42,
      topY: 0.78,
    })),
  ),
  // Right wing (6 student desks)
  ...[ 9.4, 13.4 ].flatMap((x) =>
    [ -5.5, 0.2, 5.9 ].map((z) => ({
      minX: x - 0.72,
      maxX: x + 0.72,
      minZ: z - 0.42,
      maxZ: z + 0.42,
      topY: 0.78,
    })),
  ),
  // Front Senior desk under the SENIOR board
  {
    minX: 7.4 - 1.05,
    maxX: 7.4 + 1.05,
    minZ: -12.6 - 0.48,
    maxZ: -12.6 + 0.48,
    topY: 0.82,
  },
];

export function groundHeightAt(x: number, z: number, currentY = 0): number {
  for (const d of DESK_COLLIDERS) {
    if (x >= d.minX - 0.2 && x <= d.maxX + 0.2 && z >= d.minZ - 0.2 && z <= d.maxZ + 0.2) {
      if (currentY >= d.topY - 0.18) {
        return d.topY;
      }
    }
  }
  return 0;
}

export function resolveRoomCollisions(pos: { x: number; y: number; z: number }) {
  const pad = 0.42;
  for (const d of DESK_COLLIDERS) {
    if (pos.y >= d.topY - 0.16) continue;
    const minX = d.minX - pad;
    const maxX = d.maxX + pad;
    const minZ = d.minZ - pad;
    const maxZ = d.maxZ + pad;
    if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
      const penLeft = pos.x - minX;
      const penRight = maxX - pos.x;
      const penBack = pos.z - minZ;
      const penFront = maxZ - pos.z;
      const minPen = Math.min(penLeft, penRight, penBack, penFront);
      if (minPen === penLeft) pos.x = minX;
      else if (minPen === penRight) pos.x = maxX;
      else if (minPen === penBack) pos.z = minZ;
      else pos.z = maxZ;
    }
  }
  pos.x = THREE.MathUtils.clamp(pos.x, -ROOM_HALF_W + 0.9, ROOM_HALF_W - 0.9);
  pos.z = THREE.MathUtils.clamp(pos.z, -ROOM_HALF_D + 0.9, ROOM_HALF_D - 0.9);
}

export function isOnAcousticStage(x: number, z: number): boolean {
  return Math.hypot(x, z) <= STAGE_RADIUS;
}

export interface WorldObjects {
  root: THREE.Group;
  critterMeshes: Map<string, { group: THREE.Group; legs: THREE.Object3D[]; kind: CritterKind }>;
  syncCritters: (critters: CritterItem[], dt: number) => void;
  spawnBurst: (x: number, y: number, z: number, colorHex: string) => void;
  update: (dt: number, elapsed: number, roomEnergy: number) => void;
  dispose: () => void;
}

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

function buildMouseMesh(
  disposables: { dispose: () => void }[],
): { group: THREE.Group; legs: THREE.Object3D[] } {
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const grp = new THREE.Group();

  const furMat = track(new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.78, metalness: 0.05 }));
  const pinkMat = track(new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.55 }));
  const eyeMat = track(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 }));

  const body = new THREE.Mesh(track(new THREE.SphereGeometry(0.24, 14, 12)), furMat);
  body.scale.set(0.85, 0.75, 1.35);
  body.position.set(0, 0.19, 0);
  body.castShadow = true;
  grp.add(body);

  const head = new THREE.Mesh(track(new THREE.ConeGeometry(0.14, 0.26, 12)), furMat);
  head.rotation.x = Math.PI / 2;
  head.position.set(0, 0.2, 0.34);
  grp.add(head);

  const nose = new THREE.Mesh(track(new THREE.SphereGeometry(0.04, 8, 8)), pinkMat);
  nose.position.set(0, 0.2, 0.47);
  grp.add(nose);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 14)), furMat);
    ear.rotation.x = Math.PI / 2 - 0.25;
    ear.rotation.z = side * 0.25;
    ear.position.set(side * 0.14, 0.35, 0.18);
    const inner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.07, 0.07, 0.035, 12)), pinkMat);
    ear.add(inner);
    grp.add(ear);

    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.028, 8, 8)), eyeMat);
    eye.position.set(side * 0.075, 0.24, 0.32);
    grp.add(eye);
  }

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.16, -0.28),
    new THREE.Vector3(0.08, 0.14, -0.52),
    new THREE.Vector3(-0.06, 0.18, -0.74),
  ]);
  const tail = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 12, 0.022, 6, false)), pinkMat);
  grp.add(tail);

  const legs: THREE.Object3D[] = [];
  const footGeo = track(new THREE.SphereGeometry(0.045, 8, 8));
  for (const [lx, lz] of [
    [-0.13, 0.15],
    [0.13, 0.15],
    [-0.14, -0.14],
    [0.14, -0.14],
  ]) {
    const leg = new THREE.Mesh(footGeo, pinkMat);
    leg.position.set(lx, 0.05, lz);
    grp.add(leg);
    legs.push(leg);
  }

  return { group: grp, legs };
}

function buildCockroachMesh(
  disposables: { dispose: () => void }[],
): { group: THREE.Group; legs: THREE.Object3D[] } {
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const grp = new THREE.Group();

  const shellMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x451a03,
      roughness: 0.22,
      metalness: 0.15,
      clearcoat: 0.8,
    }),
  );
  const darkMat = track(new THREE.MeshStandardMaterial({ color: 0x1c0d02, roughness: 0.5 }));

  const abdomen = new THREE.Mesh(track(new THREE.SphereGeometry(0.24, 14, 10)), shellMat);
  abdomen.scale.set(0.78, 0.38, 1.55);
  abdomen.position.set(0, 0.14, -0.05);
  abdomen.castShadow = true;
  grp.add(abdomen);

  const thorax = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 12, 10)), darkMat);
  thorax.scale.set(0.95, 0.5, 0.9);
  thorax.position.set(0, 0.15, 0.26);
  grp.add(thorax);

  for (const side of [-1, 1]) {
    const antCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.04, 0.17, 0.38),
      new THREE.Vector3(side * 0.18, 0.26, 0.58),
      new THREE.Vector3(side * 0.3, 0.22, 0.78),
    ]);
    const ant = new THREE.Mesh(track(new THREE.TubeGeometry(antCurve, 8, 0.01, 5, false)), darkMat);
    grp.add(ant);
  }

  const legs: THREE.Object3D[] = [];
  const legGeo = track(new THREE.CylinderGeometry(0.014, 0.01, 0.26, 6));
  for (const lz of [-0.14, 0.02, 0.18]) {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.14, 0.12, lz);
      const leg = new THREE.Mesh(legGeo, darkMat);
      leg.rotation.z = side * 1.05;
      leg.position.set(side * 0.1, -0.04, 0);
      pivot.add(leg);
      grp.add(pivot);
      legs.push(pivot);
    }
  }

  return { group: grp, legs };
}

function buildSnakeMesh(
  disposables: { dispose: () => void }[],
): { group: THREE.Group; legs: THREE.Object3D[] } {
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };
  const grp = new THREE.Group();

  const scaleMatA = track(
    new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.35, metalness: 0.12 }),
  );
  const scaleMatB = track(
    new THREE.MeshStandardMaterial({ color: 0x064e3b, roughness: 0.4, metalness: 0.1 }),
  );
  const bellyMat = track(
    new THREE.MeshStandardMaterial({ color: 0xa3e635, roughness: 0.5 }),
  );
  const eyeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    }),
  );
  const tongueMat = track(
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x991b1b, emissiveIntensity: 0.4 }),
  );

  // Raised menacing snake head + glowing eyes + fangs + forked tongue
  const head = new THREE.Group();
  head.position.set(0, 0.36, 0.45);
  const skull = new THREE.Mesh(track(new THREE.SphereGeometry(0.28, 14, 12)), scaleMatA);
  skull.scale.set(1.15, 0.72, 1.45);
  skull.castShadow = true;
  head.add(skull);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(track(new THREE.SphereGeometry(0.055, 8, 8)), eyeMat);
    eye.position.set(side * 0.18, 0.08, 0.16);
    const fang = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.025, 0.1, 6)),
      track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 })),
    );
    fang.rotation.x = Math.PI;
    fang.position.set(side * 0.09, -0.11, 0.28);
    head.add(eye, fang);
  }

  const tongue = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.015, 0.32)), tongueMat);
  tongue.position.set(0, -0.06, 0.44);
  head.add(tongue);
  grp.add(head);

  // 11 articulated slithering body segments (stored in `legs` for wave motion)
  const segments: THREE.Object3D[] = [];
  for (let i = 0; i < 11; i += 1) {
    const t = i / 10;
    const rad = THREE.MathUtils.lerp(0.26, 0.08, t);
    const seg = new THREE.Group();
    seg.position.set(0, Math.max(rad * 0.82, 0.18 - t * 0.06), 0.18 - i * 0.27);

    const body = new THREE.Mesh(
      track(new THREE.SphereGeometry(rad, 12, 10)),
      i % 2 === 0 ? scaleMatA : scaleMatB,
    );
    body.scale.set(1, 0.85, 1.35);
    body.castShadow = true;
    const stripe = new THREE.Mesh(track(new THREE.SphereGeometry(rad * 0.78, 8, 8)), bellyMat);
    stripe.position.y = -rad * 0.3;
    seg.add(body, stripe);
    grp.add(seg);
    segments.push(seg);
  }

  return { group: grp, legs: segments };
}

export function buildPlazaWorld(
  scene: THREE.Scene,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): WorldObjects {
  const root = new THREE.Group();
  scene.add(root);

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // 1. Wide Light-Gray Tiled Floor (Matching Reference Room)
  const floorTex = track(createRoomFloorTileTexture(maxAnisotropy));
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.72,
      metalness: 0.04,
    }),
  );
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_W * 2, ROOM_HALF_D * 2)),
    floorMat,
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  // Subtle floor ring marking center Stage Broadcast Zone
  const zoneRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.28,
      roughness: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const zoneRing = new THREE.Mesh(
    track(new THREE.RingGeometry(STAGE_RADIUS - 0.12, STAGE_RADIUS, 56)),
    zoneRingMat,
  );
  zoneRing.rotation.x = -Math.PI / 2;
  zoneRing.position.y = 0.015;
  root.add(zoneRing);

  // 2. Tiled Walls & Industrial Upper Concrete Band + Ceiling
  const tileH = 8.4;
  const upperH = ROOM_HEIGHT - tileH;

  const wallTileBackTex = track(createRoomWallTileTexture(maxAnisotropy));
  wallTileBackTex.repeat.set(9.5, 2.2);
  const wallTileSideTex = track(createRoomWallTileTexture(maxAnisotropy));
  wallTileSideTex.repeat.set(8, 2.2);

  const backWallMat = track(
    new THREE.MeshStandardMaterial({ map: wallTileBackTex, roughness: 0.68, metalness: 0.06 }),
  );
  const sideWallMat = track(
    new THREE.MeshStandardMaterial({ map: wallTileSideTex, roughness: 0.68, metalness: 0.06 }),
  );
  const upperConcreteMat = track(
    new THREE.MeshStandardMaterial({ color: 0x4b5158, roughness: 0.88, metalness: 0.08 }),
  );
  const ceilingMat = track(
    new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.9, metalness: 0.05 }),
  );

  // Back wall (-Z)
  const backLower = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_W * 2, tileH)),
    backWallMat,
  );
  backLower.position.set(0, tileH / 2, -ROOM_HALF_D);
  backLower.receiveShadow = true;
  root.add(backLower);

  const backUpper = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_W * 2, upperH)),
    upperConcreteMat,
  );
  backUpper.position.set(0, tileH + upperH / 2, -ROOM_HALF_D);
  root.add(backUpper);

  // Front wall (+Z)
  const frontLower = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_W * 2, tileH)),
    backWallMat,
  );
  frontLower.rotation.y = Math.PI;
  frontLower.position.set(0, tileH / 2, ROOM_HALF_D);
  frontLower.receiveShadow = true;
  root.add(frontLower);

  const frontUpper = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_W * 2, upperH)),
    upperConcreteMat,
  );
  frontUpper.rotation.y = Math.PI;
  frontUpper.position.set(0, tileH + upperH / 2, ROOM_HALF_D);
  root.add(frontUpper);

  // Left wall (-X)
  const leftLower = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_D * 2, tileH)),
    sideWallMat,
  );
  leftLower.rotation.y = Math.PI / 2;
  leftLower.position.set(-ROOM_HALF_W, tileH / 2, 0);
  leftLower.receiveShadow = true;
  root.add(leftLower);

  const leftUpper = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_D * 2, upperH)),
    upperConcreteMat,
  );
  leftUpper.rotation.y = Math.PI / 2;
  leftUpper.position.set(-ROOM_HALF_W, tileH + upperH / 2, 0);
  root.add(leftUpper);

  // Right wall (+X)
  const rightLower = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_D * 2, tileH)),
    sideWallMat,
  );
  rightLower.rotation.y = -Math.PI / 2;
  rightLower.position.set(ROOM_HALF_W, tileH / 2, 0);
  rightLower.receiveShadow = true;
  root.add(rightLower);

  const rightUpper = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_D * 2, upperH)),
    upperConcreteMat,
  );
  rightUpper.rotation.y = -Math.PI / 2;
  rightUpper.position.set(ROOM_HALF_W, tileH + upperH / 2, 0);
  root.add(rightUpper);

  // Ceiling slab
  const ceiling = new THREE.Mesh(
    track(new THREE.PlaneGeometry(ROOM_HALF_W * 2, ROOM_HALF_D * 2)),
    ceilingMat,
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM_HEIGHT;
  root.add(ceiling);

  // Dark corner structural columns
  const colGeo = track(new THREE.BoxGeometry(0.9, ROOM_HEIGHT, 0.9));
  for (const [cx, cz] of [
    [-ROOM_HALF_W + 0.45, -ROOM_HALF_D + 0.45],
    [ROOM_HALF_W - 0.45, -ROOM_HALF_D + 0.45],
    [-ROOM_HALF_W + 0.45, ROOM_HALF_D - 0.45],
    [ROOM_HALF_W - 0.45, ROOM_HALF_D - 0.45],
  ]) {
    const col = new THREE.Mesh(colGeo, upperConcreteMat);
    col.position.set(cx, ROOM_HEIGHT / 2, cz);
    root.add(col);
  }

  // 3. Back Wall Reference Architecture: Steel Door, Circular Portal Chute, Meter Box & Overhead Pipe
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.42, metalness: 0.65 }),
  );
  const doorLeafMat = track(
    new THREE.MeshStandardMaterial({ color: 0x454a4f, roughness: 0.55, metalness: 0.35 }),
  );
  const silverMetalMat = track(
    new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.35, metalness: 0.72 }),
  );
  const voidBlackMat = track(
    new THREE.MeshBasicMaterial({ color: 0x050608 }),
  );

  // Door assembly at x = -5.2, z = -15.92
  const doorGroup = new THREE.Group();
  doorGroup.position.set(-5.2, 0, -ROOM_HALF_D + 0.08);
  const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(2.5, 4.3, 0.18)), darkMetalMat);
  doorFrame.position.y = 2.15;
  const doorLeaf = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 4.05, 0.12)), doorLeafMat);
  doorLeaf.position.set(0, 2.04, 0.05);
  const doorHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.07, 0.14)), silverMetalMat);
  doorHandle.position.set(0.76, 1.95, 0.14);
  const keypad = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.18, 0.28, 0.08)),
    track(new THREE.MeshStandardMaterial({ color: 0x1e293b, emissive: 0x38bdf8, emissiveIntensity: 0.5 })),
  );
  keypad.position.set(1.42, 2.15, 0.06);
  doorGroup.add(doorFrame, doorLeaf, doorHandle, keypad);
  root.add(doorGroup);

  // Circular tunnel chute next to door (like reference screenshot)
  const chuteGroup = new THREE.Group();
  chuteGroup.position.set(-2.35, 2.15, -ROOM_HALF_D + 0.06);
  const chuteCollar = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.95, 0.14, 14, 36)),
    darkMetalMat,
  );
  const chuteVoid = new THREE.Mesh(track(new THREE.CircleGeometry(0.92, 32)), voidBlackMat);
  chuteVoid.position.z = 0.02;
  chuteGroup.add(chuteCollar, chuteVoid);
  root.add(chuteGroup);

  // Control / Monitor Box above the circular chute
  const panelTex = track(createControlPanelTexture(maxAnisotropy));
  const panelMat = track(
    new THREE.MeshStandardMaterial({
      map: panelTex,
      roughness: 0.45,
      metalness: 0.35,
      emissive: 0x1e293b,
      emissiveIntensity: 0.25,
    }),
  );
  const controlBox = new THREE.Mesh(track(new THREE.BoxGeometry(2.2, 1.15, 0.22)), panelMat);
  controlBox.position.set(-2.35, 3.85, -ROOM_HALF_D + 0.12);
  root.add(controlBox);

  // Overhead industrial ventilation pipe running along upper left-back corner
  const pipeMat = track(new THREE.MeshStandardMaterial({ color: 0x7c848e, roughness: 0.48, metalness: 0.55 }));
  const backPipe = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.24, 0.24, 17.5, 14)),
    pipeMat,
  );
  backPipe.rotation.z = Math.PI / 2;
  backPipe.position.set(-10.1, 8.8, -ROOM_HALF_D + 0.38);
  root.add(backPipe);

  const sidePipe = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.24, 0.24, 24, 14)),
    pipeMat,
  );
  sidePipe.rotation.x = Math.PI / 2;
  sidePipe.position.set(-ROOM_HALF_W + 0.38, 8.8, -4);
  root.add(sidePipe);

  // Upper-right round wall vent grille
  const ventOuter = new THREE.Mesh(track(new THREE.CylinderGeometry(0.95, 0.95, 0.16, 24)), darkMetalMat);
  ventOuter.rotation.x = Math.PI / 2;
  ventOuter.position.set(16.2, 9.6, -ROOM_HALF_D + 0.08);
  const ventInner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.7, 0.7, 0.2, 24)), silverMetalMat);
  ventInner.rotation.x = Math.PI / 2;
  ventInner.position.set(16.2, 9.6, -ROOM_HALF_D + 0.09);
  root.add(ventOuter, ventInner);

  // 4. Instanced Wall Push-Buttons ("100 Button" grid look from screenshot!)
  const btnPositions: { x: number; y: number; z: number; rotY: number }[] = [];
  const btnRowsY = [2.05, 4.1, 6.15];
  // Back wall left of door
  for (const by of btnRowsY) {
    for (let bx = -16.5; bx <= -8.0; bx += 2.75) {
      btnPositions.push({ x: bx, y: by, z: -ROOM_HALF_D + 0.06, rotY: 0 });
    }
  }
  // Back wall far right edge
  for (const by of btnRowsY) {
    btnPositions.push({ x: 16.5, y: by, z: -ROOM_HALF_D + 0.06, rotY: 0 });
  }
  // Left & Right tiled walls
  for (const by of btnRowsY) {
    for (let bz = -12.5; bz <= 12.5; bz += 4.2) {
      btnPositions.push({ x: -ROOM_HALF_W + 0.06, y: by, z: bz, rotY: Math.PI / 2 });
      btnPositions.push({ x: ROOM_HALF_W - 0.06, y: by, z: bz, rotY: -Math.PI / 2 });
    }
  }

  const housingGeo = track(new THREE.BoxGeometry(0.46, 0.46, 0.1));
  const housingMat = track(new THREE.MeshStandardMaterial({ color: 0x646c75, roughness: 0.55, metalness: 0.35 }));
  const capGeo = track(new THREE.CylinderGeometry(0.14, 0.15, 0.12, 12));
  capGeo.rotateX(Math.PI / 2);
  const capMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.45,
      roughness: 0.32,
    }),
  );

  const btnHousings = new THREE.InstancedMesh(housingGeo, housingMat, btnPositions.length);
  const btnCaps = new THREE.InstancedMesh(capGeo, capMat, btnPositions.length);
  const dummy = new THREE.Object3D();
  btnPositions.forEach((bp, idx) => {
    dummy.position.set(bp.x, bp.y, bp.z);
    dummy.rotation.set(0, bp.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    btnHousings.setMatrixAt(idx, dummy.matrix);

    const nx = Math.sin(bp.rotY) * 0.08;
    const nz = Math.cos(bp.rotY) * 0.08;
    dummy.position.set(bp.x + nx, bp.y, bp.z + nz);
    dummy.updateMatrix();
    btnCaps.setMatrixAt(idx, dummy.matrix);
  });
  btnHousings.instanceMatrix.needsUpdate = true;
  btnCaps.instanceMatrix.needsUpdate = true;
  btnHousings.computeBoundingSphere();
  btnCaps.computeBoundingSphere();
  root.add(btnHousings, btnCaps);

  // 5. Giant Framed "SENIOR" Board on the Back Wall (prominently readable!)
  const boardTex = track(createSeniorBoardTexture(maxAnisotropy));
  const boardFaceMat = track(
    new THREE.MeshStandardMaterial({
      map: boardTex,
      roughness: 0.62,
      metalness: 0.05,
    }),
  );
  const boardFrameMat = track(
    new THREE.MeshStandardMaterial({ color: 0x272b33, roughness: 0.4, metalness: 0.6 }),
  );
  const chalkWoodMat = track(
    new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.72 }),
  );

  const buildSeniorBoard = (x: number, y: number, z: number, rotY: number, width: number, height: number) => {
    const grp = new THREE.Group();
    grp.position.set(x, y, z);
    grp.rotation.y = rotY;

    const frame = new THREE.Mesh(
      track(new THREE.BoxGeometry(width + 0.45, height + 0.45, 0.16)),
      boardFrameMat,
    );
    frame.castShadow = true;
    const face = new THREE.Mesh(
      track(new THREE.PlaneGeometry(width, height)),
      boardFaceMat,
    );
    face.position.z = 0.095;
    const tray = new THREE.Mesh(
      track(new THREE.BoxGeometry(width + 0.25, 0.14, 0.28)),
      chalkWoodMat,
    );
    tray.position.set(0, -height / 2 - 0.14, 0.12);

    // Chalk sticks on ledge
    const chalkGeo = track(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 8));
    chalkGeo.rotateZ(Math.PI / 2);
    const chalkWhite = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 }));
    const chalkAmber = track(new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.9 }));
    const c1 = new THREE.Mesh(chalkGeo, chalkWhite);
    c1.position.set(-1.1, -height / 2 - 0.04, 0.18);
    const c2 = new THREE.Mesh(chalkGeo, chalkAmber);
    c2.position.set(-0.6, -height / 2 - 0.04, 0.18);
    grp.add(frame, face, tray, c1, c2);
    root.add(grp);
  };

  // Primary giant SENIOR board on the back wall (next to door & chute, facing lobby & arena!)
  buildSeniorBoard(7.4, 4.65, -ROOM_HALF_D + 0.14, 0, 13.8, 6.4);
  // Secondary SENIOR board on the front wall so turning around shows it too
  buildSeniorBoard(0, 4.65, ROOM_HALF_D - 0.14, Math.PI, 12.0, 5.6);

  // 6. Student Tables & Chairs (Composite multi-part classroom desks & chairs)
  const deskWoodMat = track(
    new THREE.MeshStandardMaterial({ color: 0xc89b68, roughness: 0.52, metalness: 0.06 }),
  );
  const deskSteelMat = track(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.68 }),
  );
  const chairPadMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.62, metalness: 0.08 }),
  );
  const paperMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 }),
  );
  const bookCoverMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.65 }),
  );

  const topGeo = track(new THREE.BoxGeometry(1.42, 0.07, 0.82));
  const shelfGeo = track(new THREE.BoxGeometry(1.2, 0.03, 0.56));
  const deskLegGeo = track(new THREE.CylinderGeometry(0.026, 0.024, 0.74, 8));
  const chairSeatGeo = track(new THREE.BoxGeometry(0.56, 0.06, 0.52));
  const chairBackGeo = track(new THREE.BoxGeometry(0.54, 0.44, 0.06));
  const chairLegGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 6));
  const chairPostGeo = track(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 6));
  const bookGeo = track(new THREE.BoxGeometry(0.32, 0.035, 0.42));

  const buildStudentSet = (x: number, z: number, facingRotY: number, scale = 1, hasBook = true) => {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = facingRotY;
    grp.scale.setScalar(scale);

    // Desk top & book shelf
    const top = new THREE.Mesh(topGeo, deskWoodMat);
    top.position.set(0, 0.75, 0);
    top.castShadow = true;
    top.receiveShadow = true;
    grp.add(top);

    const shelf = new THREE.Mesh(shelfGeo, deskSteelMat);
    shelf.position.set(0, 0.56, 0);
    grp.add(shelf);

    for (const [lx, lz] of [
      [-0.62, -0.33],
      [0.62, -0.33],
      [-0.62, 0.33],
      [0.62, 0.33],
    ]) {
      const leg = new THREE.Mesh(deskLegGeo, deskSteelMat);
      leg.position.set(lx, 0.37, lz);
      leg.castShadow = true;
      grp.add(leg);
    }

    if (hasBook) {
      const cover = new THREE.Mesh(bookGeo, bookCoverMat);
      cover.position.set(-0.22, 0.805, 0.04);
      cover.rotation.y = 0.14;
      const pages = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.29, 0.025, 0.39)),
        paperMat,
      );
      pages.position.set(0.24, 0.80, -0.05);
      pages.rotation.y = -0.22;
      grp.add(cover, pages);
    }

    // Student Chair tucked in front (+z side)
    const chair = new THREE.Group();
    chair.position.set(0, 0, 0.62);

    const seat = new THREE.Mesh(chairSeatGeo, chairPadMat);
    seat.position.set(0, 0.46, 0);
    seat.castShadow = true;
    chair.add(seat);

    const backrest = new THREE.Mesh(chairBackGeo, chairPadMat);
    backrest.position.set(0, 0.78, 0.24);
    backrest.castShadow = true;
    chair.add(backrest);

    for (const [cx, cz] of [
      [-0.23, -0.21],
      [0.23, -0.21],
      [-0.23, 0.21],
      [0.23, 0.21],
    ]) {
      const cleg = new THREE.Mesh(chairLegGeo, deskSteelMat);
      cleg.position.set(cx, 0.23, cz);
      chair.add(cleg);
    }
    for (const sx of [-0.21, 0.21]) {
      const post = new THREE.Mesh(chairPostGeo, deskSteelMat);
      post.position.set(sx, 0.68, 0.24);
      chair.add(post);
    }

    grp.add(chair);
    root.add(grp);
  };

  // Left & Right student table-chair wings facing the front SENIOR board (-Z)
  for (const x of [-13.4, -9.4]) {
    for (const z of [-5.5, 0.2, 5.9]) {
      buildStudentSet(x, z, 0, 1.0, (x + z) % 2 !== 0);
    }
  }
  for (const x of [9.4, 13.4]) {
    for (const z of [-5.5, 0.2, 5.9]) {
      buildStudentSet(x, z, 0, 1.0, (x + z) % 2 === 0);
    }
  }
  // Front Senior Lecturer / Head Student Table under the giant SENIOR board (facing the class +Z)
  buildStudentSet(7.4, -12.6, Math.PI, 1.15, true);

  // 7. Ceiling Fluorescent / LED Light Strips & Wall Wash Lights
  const fixtureHousingMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5, metalness: 0.5 }),
  );
  const bulbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf1f5f9,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    }),
  );
  const stripPositions: [number, number][] = [
    [-8, -8],
    [8, -8],
    [-8, 1],
    [8, 1],
    [-8, 9],
    [8, 9],
  ];
  for (const [lx, lz] of stripPositions) {
    const housing = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.14, 0.65)), fixtureHousingMat);
    housing.position.set(lx, ROOM_HEIGHT - 0.08, lz);
    const tube = new THREE.Mesh(track(new THREE.BoxGeometry(3.5, 0.06, 0.44)), bulbMat);
    tube.position.set(lx, ROOM_HEIGHT - 0.16, lz);
    root.add(housing, tube);
  }

  // Non-shadow point lights recreating the wall-wash ceiling glow hotspots in the photo
  for (const [px, py, pz] of [
    [-4.5, 7.8, -12.8],
    [7.0, 7.8, -12.8],
    [0, 8.8, 4.5],
  ]) {
    const wash = new THREE.PointLight(0xf8fafc, 32, 34, 1.6);
    wash.position.set(px, py, pz);
    root.add(wash);
  }

  // 8. Running Mice, Cockroaches & Big Snakes Sync
  const critterMeshes = new Map<
    string,
    { group: THREE.Group; legs: THREE.Object3D[]; kind: CritterKind }
  >();

  const syncCritters = (critters: CritterItem[], dt: number) => {
    const activeIds = new Set(critters.map((c) => c.id));
    for (const [id, entry] of critterMeshes.entries()) {
      if (!activeIds.has(id)) {
        root.remove(entry.group);
        critterMeshes.delete(id);
      }
    }
    for (const c of critters) {
      let entry = critterMeshes.get(c.id);
      if (!entry) {
        const built =
          c.kind === 'mouse'
            ? buildMouseMesh(disposables)
            : c.kind === 'snake'
              ? buildSnakeMesh(disposables)
              : buildCockroachMesh(disposables);
        built.group.position.set(c.x, 0, c.z);
        built.group.rotation.y = c.rotY;
        root.add(built.group);
        entry = { ...built, kind: c.kind };
        critterMeshes.set(c.id, entry);
      } else {
        entry.group.position.x = THREE.MathUtils.damp(entry.group.position.x, c.x, 10, dt);
        entry.group.position.z = THREE.MathUtils.damp(entry.group.position.z, c.z, 10, dt);
        let rDiff = c.rotY - entry.group.rotation.y;
        while (rDiff > Math.PI) rDiff -= Math.PI * 2;
        while (rDiff < -Math.PI) rDiff += Math.PI * 2;
        entry.group.rotation.y += rDiff * (1 - Math.exp(-12 * dt));
      }
    }
  };

  // 9. Pooled Impact / Bat Hit Spark Particles
  const MAX_BURST = 120;
  const burstPool: BurstParticle[] = Array.from({ length: MAX_BURST }, () => ({
    active: false,
    x: 0,
    y: -99,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 0.6,
  }));
  const burstPos = new Float32Array(MAX_BURST * 3);
  const burstCol = new Float32Array(MAX_BURST * 3);
  const burstGeo = track(new THREE.BufferGeometry());
  burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
  burstGeo.setAttribute('color', new THREE.BufferAttribute(burstCol, 3));
  const burstMat = track(
    new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    }),
  );
  const burstPoints = new THREE.Points(burstGeo, burstMat);
  burstPoints.frustumCulled = false;
  root.add(burstPoints);

  const _tmpColor = new THREE.Color();
  const spawnBurst = (x: number, y: number, z: number, colorHex: string) => {
    _tmpColor.set(colorHex);
    let spawned = 0;
    for (let i = 0; i < MAX_BURST && spawned < 22; i += 1) {
      const p = burstPool[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        const theta = Math.random() * Math.PI * 2;
        const speed = 2.4 + Math.random() * 4.2;
        p.vx = Math.cos(theta) * speed;
        p.vy = 2.8 + Math.random() * 3.5;
        p.vz = Math.sin(theta) * speed;
        p.life = 0;
        p.maxLife = 0.42 + Math.random() * 0.25;
        burstCol[i * 3] = _tmpColor.r;
        burstCol[i * 3 + 1] = _tmpColor.g;
        burstCol[i * 3 + 2] = _tmpColor.b;
        spawned += 1;
      }
    }
    burstGeo.attributes.color.needsUpdate = true;
  };

  const update = (dt: number, elapsed: number, roomEnergy: number) => {
    zoneRingMat.emissiveIntensity = 0.25 + roomEnergy * 0.85;

    for (const entry of critterMeshes.values()) {
      const freq = entry.kind === 'cockroach' ? 28 : entry.kind === 'snake' ? 8.5 : 20;
      for (let i = 0; i < entry.legs.length; i += 1) {
        const phase = elapsed * freq + i * (entry.kind === 'snake' ? 0.65 : 1.5);
        if (entry.kind === 'mouse') {
          entry.legs[i].position.y = 0.045 + Math.abs(Math.sin(phase)) * 0.04;
        } else if (entry.kind === 'snake') {
          entry.legs[i].position.x = Math.sin(phase) * (0.14 + i * 0.025);
        } else {
          entry.legs[i].rotation.y = Math.sin(phase) * 0.45;
        }
      }
    }

    let burstDirty = false;
    for (let i = 0; i < MAX_BURST; i += 1) {
      const p = burstPool[i];
      if (p.active) {
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          burstPos[i * 3 + 1] = -99;
        } else {
          p.vy -= 10.5 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          burstPos[i * 3] = p.x;
          burstPos[i * 3 + 1] = p.y;
          burstPos[i * 3 + 2] = p.z;
        }
        burstDirty = true;
      } else {
        burstPos[i * 3 + 1] = -99;
      }
    }
    if (burstDirty) {
      burstGeo.attributes.position.needsUpdate = true;
    }
  };

  const dispose = () => {
    scene.remove(root);
    for (const d of disposables) d.dispose();
  };

  return {
    root,
    critterMeshes,
    syncCritters,
    spawnBurst,
    update,
    dispose,
  };
}
