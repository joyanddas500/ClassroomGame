import * as THREE from 'three';
import type { AvatarConfig, BatStyle, EmoteType } from '../types/room.ts';
import {
  createBatWoodTexture,
  drawChatBubbleCanvas,
  drawNameplateCanvas,
} from './proceduralTextures.ts';

export interface AvatarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  headGroup: THREE.Group;
  mouthMesh: THREE.Mesh;
  batGroup: THREE.Group;
  acousticRing: THREE.Mesh;
  acousticRingMat: THREE.MeshBasicMaterial;
  nameSprite: THREE.Sprite;
  nameCanvas: HTMLCanvasElement;
  nameTex: THREE.CanvasTexture;
  chatSprite: THREE.Sprite;
  chatCanvas: HTMLCanvasElement;
  chatTex: THREE.CanvasTexture;
  chatExpiresAt: number;
  configKey: string;
  lastName: string;
  lastStage: boolean;
  lastSpeaking: boolean;
  walkPhase: number;
  swingTimer: number;
  hitTimer: number;
  dispose: () => void;
}

export function avatarConfigKey(cfg: AvatarConfig): string {
  return `${cfg.gender}|${cfg.hair}|${cfg.bat}|${cfg.skinColor}|${cfg.hairColor}|${cfg.outfitColor}|${cfg.eyeColor}`;
}

function buildBatMesh(
  batStyle: BatStyle,
  batWoodTex: THREE.CanvasTexture,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  disposables: { dispose: () => void }[],
): THREE.Group {
  const grp = new THREE.Group();
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  if (batStyle === 'host_mic') {
    const handleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.6 }),
    );
    const grilleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.85 }),
    );
    const ringMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.45,
        roughness: 0.3,
      }),
    );
    const stick = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.026, 0.02, 0.28, 10)), handleMat);
    stick.position.y = 0.14;
    const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.032, 0.008, 8, 14)), ringMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.27;
    const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 12, 10)), grilleMat);
    bulb.position.y = 0.31;
    grp.add(stick, collar, bulb);
    return grp;
  }

  const isGold = batStyle === 'golden_slugger';
  const isBamboo = batStyle === 'bamboo';
  const hasSpikes = batStyle === 'hell_slugger' || batStyle === 'golden_slugger';

  const barrelMat = trackMat(
    isGold
      ? new THREE.MeshPhysicalMaterial({
          color: 0xfbbf24,
          metalness: 0.9,
          roughness: 0.2,
          clearcoat: 0.5,
        })
      : isBamboo
        ? new THREE.MeshStandardMaterial({ color: 0xb7d57b, roughness: 0.55, metalness: 0.05 })
        : new THREE.MeshStandardMaterial({
            map: batWoodTex,
            color: batStyle === 'hell_slugger' ? 0xd9a77e : 0xf2c99b,
            roughness: 0.52,
            metalness: 0.08,
          }),
  );

  const gripMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.88, metalness: 0.05 }),
  );
  const spikeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isGold ? 0xe2e8f0 : 0x94a3b8,
      metalness: 0.92,
      roughness: 0.18,
    }),
  );

  const knob = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 10, 8)), gripMat);
  knob.position.y = -0.04;
  grp.add(knob);

  const handle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.032, 0.36, 10)),
    gripMat,
  );
  handle.position.y = 0.15;
  grp.add(handle);

  const barrel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.082, 0.038, 0.72, 14)),
    barrelMat,
  );
  barrel.position.y = 0.68;
  barrel.castShadow = true;
  grp.add(barrel);

  const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.082, 12, 10)), barrelMat);
  cap.scale.set(1, 0.5, 1);
  cap.position.y = 1.04;
  grp.add(cap);

  if (hasSpikes) {
    const spikeGeo = trackGeo(new THREE.ConeGeometry(0.017, 0.16, 6));
    spikeGeo.translate(0, 0.08, 0);
    const rings = [0.54, 0.68, 0.82, 0.95];
    rings.forEach((ry, rIdx) => {
      const count = rIdx === 0 ? 3 : 4;
      for (let i = 0; i < count; i += 1) {
        const angle = (i / count) * Math.PI * 2 + rIdx * 0.55;
        const spike = new THREE.Mesh(spikeGeo, spikeMat);
        spike.position.set(Math.cos(angle) * 0.068, ry, Math.sin(angle) * 0.068);
        spike.rotation.z = -Math.PI / 2;
        spike.rotation.y = -angle;
        grp.add(spike);
      }
    });
  }

  return grp;
}

export function buildAvatarRig(
  config: AvatarConfig,
  name: string,
  contactShadowTex: THREE.CanvasTexture,
  isSelf = false,
  maxAnisotropy = 4,
): AvatarRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const isGirl = config.gender === 'girl';

  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(config.skinColor),
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(config.hairColor),
      roughness: 0.48,
      metalness: 0.08,
    }),
  );
  const outfitMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(config.outfitColor),
      roughness: 0.66,
      metalness: 0.05,
    }),
  );
  const pantsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isGirl ? 0x7ea7d8 : 0x475569, // Light-blue cuffed jeans for girl, charcoal pants for boy
      roughness: 0.76,
      metalness: 0.04,
    }),
  );
  const shoeMainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: isGirl ? new THREE.Color(config.outfitColor) : 0xf8fafc,
      roughness: 0.44,
      metalness: 0.05,
    }),
  );
  const darkTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e1410, roughness: 0.35 }),
  );
  const whiteMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 }),
  );
  const irisMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(config.eyeColor),
      emissive: new THREE.Color(config.eyeColor),
      emissiveIntensity: 0.18,
      roughness: 0.16,
    }),
  );
  const blushMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.68 }),
  );
  const bagMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd6bfa6, roughness: 0.72 }),
  );

  // 1. Grounded contact shadow
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    }),
  );
  const contactShadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.3, 1.3)), shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);

  // 2. Spatial acoustic floor ring
  const acousticRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(config.outfitColor),
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const acousticRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.55, 0.64, 32)),
    acousticRingMat,
  );
  acousticRing.rotation.x = -Math.PI / 2;
  acousticRing.position.y = 0.024;
  root.add(acousticRing);

  // 3. Legs & Cuffed Jeans/Pants + Sneakers (matching chibi artwork!)
  const makeLeg = (side: -1 | 1) => {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.14, 0.52, 0);

    const pantLeg = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.088, 0.22, 6, 12)),
      pantsMat,
    );
    pantLeg.position.y = -0.17;
    pantLeg.castShadow = true;
    legGroup.add(pantLeg);

    // Rolled denim/cargo cuff
    const cuff = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.098, 0.098, 0.065, 12)),
      pantsMat,
    );
    cuff.position.y = -0.32;
    legGroup.add(cuff);

    const ankle = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.08, 10)),
      skinMat,
    );
    ankle.position.y = -0.39;
    legGroup.add(ankle);

    // Rounded Chibi Sneaker
    const shoe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.17, 0.11, 0.26)),
      shoeMainMat,
    );
    shoe.position.set(0, -0.45, 0.045);
    shoe.castShadow = true;
    legGroup.add(shoe);

    const toeCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.085, 10, 8)),
      whiteMat,
    );
    toeCap.scale.set(1, 0.62, 1);
    toeCap.position.set(0, -0.46, 0.14);
    legGroup.add(toeCap);

    const sole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.18, 0.045, 0.28)),
      whiteMat,
    );
    sole.position.set(0, -0.5, 0.048);
    legGroup.add(sole);

    return legGroup;
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  bodyPivot.add(leftLeg, rightLeg);

  // 4. Chibi Hoodie Torso (Girl Pink Hoodie / Boy Blue Hoodie + Inner White Tee + Kangaroo Pocket!)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 0.84;
  bodyPivot.add(torsoGroup);

  const hoodie = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.21, 0.24, 0.52, 18)),
    outfitMat,
  );
  hoodie.scale.set(1.12, 1, 0.88);
  hoodie.position.y = 0.02;
  hoodie.castShadow = true;
  torsoGroup.add(hoodie);

  // White inner t-shirt panel
  const innerTee = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.14, 0.44, 0.05)),
    whiteMat,
  );
  innerTee.position.set(0, 0.04, 0.195);
  torsoGroup.add(innerTee);

  // Front hoodie pocket
  const pocket = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.15, 0.05)),
    outfitMat,
  );
  pocket.position.set(0, -0.1, 0.19);
  torsoGroup.add(pocket);

  // Plush hood collar around neck & back
  const hoodCollar = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.18, 0.065, 10, 20)),
    outfitMat,
  );
  hoodCollar.rotation.x = Math.PI / 2 + 0.22;
  hoodCollar.position.set(0, 0.27, -0.02);
  torsoGroup.add(hoodCollar);

  // Boy Crossbody Tan Backpack + Art Sticks (from attached artwork!)
  if (!isGirl) {
    const pack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.36, 0.18)), bagMat);
    pack.position.set(0, 0.02, -0.24);
    pack.castShadow = true;
    torsoGroup.add(pack);

    const strap = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.25, 0.026, 8, 22)), bagMat);
    strap.rotation.y = Math.PI / 2;
    strap.rotation.x = 0.65;
    strap.position.set(0.02, 0.04, 0);
    torsoGroup.add(strap);

    for (let i = 0; i < 3; i += 1) {
      const stick = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.44, 6)),
        darkTrimMat,
      );
      stick.position.set(0.08 + i * 0.035, 0.24, -0.24);
      stick.rotation.z = -0.15;
      torsoGroup.add(stick);
    }
  }

  // 5. Chibi Arms & Hands (+ Bat or Host Mic in Right Hand)
  const makeArm = (side: -1 | 1) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.28, 1.07, 0);

    const sleeve = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.078, 0.21, 6, 12)),
      outfitMat,
    );
    sleeve.position.y = -0.16;
    sleeve.castShadow = true;
    armGroup.add(sleeve);

    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 12, 10)), skinMat);
    hand.position.y = -0.34;
    armGroup.add(hand);

    return armGroup;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  bodyPivot.add(leftArm, rightArm);

  const batWoodTex = createBatWoodTexture(maxAnisotropy);
  disposables.push(batWoodTex);
  const batGroup = buildBatMesh(config.bat, batWoodTex, trackGeo, disposables);
  batGroup.position.set(0, -0.36, 0.05);
  batGroup.rotation.set(
    config.bat === 'host_mic' ? Math.PI * 0.25 : Math.PI * 0.42,
    0,
    -0.12,
  );
  rightArm.add(batGroup);

  // 6. Oversized Cute Chibi Anime Head, Big Glossy Eyes, Blush & Smile
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.5, 0);
  bodyPivot.add(headGroup);

  const neck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.072, 0.088, 0.14, 10)),
    skinMat,
  );
  neck.position.y = -0.28;
  headGroup.add(neck);

  const headSphere = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.34, 26, 22)),
    skinMat,
  );
  headSphere.scale.set(1.06, 0.96, 0.98);
  headSphere.castShadow = true;
  headGroup.add(headSphere);

  // Cute round chibi ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.07, 10, 10)), skinMat);
    ear.scale.set(0.6, 1, 0.8);
    ear.position.set(side * 0.34, -0.04, 0.0);
    headGroup.add(ear);
  }

  // Big Glossy Chibi Anime Eyes
  for (const side of [-1, 1]) {
    const eyeGrp = new THREE.Group();
    eyeGrp.position.set(side * 0.125, -0.02, 0.302);
    eyeGrp.rotation.y = side * 0.18;

    const sclera = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.075, 14, 12)), whiteMat);
    sclera.scale.set(0.95, 1.18, 0.32);
    eyeGrp.add(sclera);

    const iris = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.06, 14, 12)), irisMat);
    iris.scale.set(0.92, 1.15, 0.32);
    iris.position.set(-side * 0.006, -0.005, 0.015);
    eyeGrp.add(iris);

    const pupil = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.036, 12, 10)), darkTrimMat);
    pupil.scale.set(0.92, 1.12, 0.32);
    pupil.position.set(-side * 0.006, -0.004, 0.024);
    eyeGrp.add(pupil);

    // Big top-right + tiny bottom-left anime eye glints
    const glintBig = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.022, 8, 8)), whiteMat);
    glintBig.position.set(0.022, 0.032, 0.034);
    const glintSmall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.011, 8, 8)), whiteMat);
    glintSmall.position.set(-0.018, -0.026, 0.034);
    eyeGrp.add(glintBig, glintSmall);

    // Curved upper lash & eyebrow
    const lash = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.02, 0.025)), darkTrimMat);
    lash.position.set(0, 0.082, 0.014);
    lash.rotation.z = side * -0.1;
    const brow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.016, 0.02)), hairMat);
    brow.position.set(0, 0.125, 0.014);
    brow.rotation.z = side * -0.08;
    eyeGrp.add(lash, brow);

    headGroup.add(eyeGrp);

    const blush = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.044, 8, 8)), blushMat);
    blush.scale.set(1.5, 0.65, 0.3);
    blush.position.set(side * 0.185, -0.1, 0.27);
    headGroup.add(blush);
  }

  // Cheerful open mouth (animates when talking)
  const mouthMesh = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.036, 12, 10)),
    blushMat,
  );
  mouthMesh.scale.set(1.25, 0.6, 0.4);
  mouthMesh.position.set(0, -0.155, 0.305);
  headGroup.add(mouthMesh);

  // 7. Silky Chibi Hairstyles + White Over-Ear Headphones (for Girl!)
  const hairCap = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.362, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.63)),
    hairMat,
  );
  hairCap.rotation.x = -0.26;
  hairCap.position.set(0, 0.015, -0.015);
  hairCap.castShadow = true;
  headGroup.add(hairCap);

  // Soft parted anime bangs
  for (let i = -2; i <= 2; i += 1) {
    const bang = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.082, 0.22, 7)), hairMat);
    bang.position.set(i * 0.08, 0.17, 0.3 - Math.abs(i) * 0.025);
    bang.rotation.x = Math.PI - 0.36;
    bang.rotation.z = i * 0.14;
    headGroup.add(bang);
  }

  // Long flowing back hair for Girl (unless short hair selected)
  if (isGirl && (config.hair === 'headphones' || config.hair === 'bob' || config.hair === 'cat_hood')) {
    const backMane = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.33, 0.4, 0.62, 18, 1, false, Math.PI * 0.55, Math.PI * 0.9)),
      hairMat,
    );
    backMane.position.set(0, -0.22, -0.07);
    backMane.castShadow = true;
    headGroup.add(backMane);

    for (const side of [-1, 1]) {
      const sideLock = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.085, 0.44, 8)), hairMat);
      sideLock.position.set(side * 0.3, -0.18, 0.08);
      sideLock.rotation.x = Math.PI;
      sideLock.rotation.z = side * 0.1;
      headGroup.add(sideLock);
    }
  }

  if (config.hair === 'headphones') {
    const hpWhiteMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.15 }),
    );
    const hpCushionMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72 }),
    );
    const headband = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.38, 0.036, 10, 26, Math.PI)),
      hpWhiteMat,
    );
    headband.position.set(0, 0.05, 0.01);
    headGroup.add(headband);

    for (const side of [-1, 1]) {
      const cup = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.09, 18)),
        hpWhiteMat,
      );
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.385, 0.01, 0.01);
      const pad = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.115, 0.032, 8, 18)),
        hpCushionMat,
      );
      pad.rotation.y = Math.PI / 2;
      pad.position.set(side * 0.34, 0.01, 0.01);
      headGroup.add(cup, pad);
    }
  } else if (config.hair === 'layered') {
    // Layered messy boy hair locks + cute top cowlick
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const tuft = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.1, 0.26, 6)), hairMat);
      tuft.position.set(Math.cos(a) * 0.2, 0.27, Math.sin(a) * 0.2 - 0.04);
      tuft.rotation.z = -Math.cos(a) * 0.85;
      tuft.rotation.x = Math.sin(a) * 0.85;
      headGroup.add(tuft);
    }
    const ahoge = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.06, 0.2, 6)), hairMat);
    ahoge.position.set(0.04, 0.38, 0.02);
    ahoge.rotation.z = -0.45;
    headGroup.add(ahoge);
  } else if (config.hair === 'spiky') {
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * Math.PI * 2;
      const spike = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.11, 0.34, 6)), hairMat);
      spike.position.set(Math.cos(a) * 0.22, 0.27 + (i % 2) * 0.06, Math.sin(a) * 0.22 - 0.04);
      spike.rotation.z = -Math.cos(a) * 0.65;
      spike.rotation.x = Math.sin(a) * 0.65;
      spike.castShadow = true;
      headGroup.add(spike);
    }
  } else if (config.hair === 'twintails') {
    for (const side of [-1, 1]) {
      const tail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.13, 0.68, 10)), hairMat);
      tail.position.set(side * 0.4, -0.08, -0.08);
      tail.rotation.z = side * 0.32;
      tail.rotation.x = Math.PI + 0.15;
      tail.castShadow = true;
      headGroup.add(tail);

      const tie = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.065, 0.024, 8, 14)), outfitMat);
      tie.position.set(side * 0.33, 0.18, -0.05);
      tie.rotation.y = Math.PI / 2;
      headGroup.add(tie);
    }
  } else if (config.hair === 'sweep') {
    const crest = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.14, 0.4, 7)), hairMat);
    crest.position.set(0.1, 0.34, 0.05);
    crest.rotation.z = -0.55;
    crest.rotation.x = -0.2;
    headGroup.add(crest);
  } else if (config.hair === 'cat_hood') {
    const hood = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.38, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.68)),
      outfitMat,
    );
    hood.rotation.x = -0.3;
    headGroup.add(hood);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.1, 0.22, 5)), outfitMat);
      ear.position.set(side * 0.22, 0.36, 0);
      ear.rotation.z = -side * 0.26;
      headGroup.add(ear);
    }
  } else if (config.hair === 'bandana') {
    const band = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.365, 0.365, 0.09, 20)),
      outfitMat,
    );
    band.position.set(0, 0.16, 0);
    headGroup.add(band);
    const plate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.065, 0.03)), whiteMat);
    plate.position.set(0, 0.16, 0.36);
    headGroup.add(plate);
  } else if (config.hair === 'straw_hat') {
    const strawMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.72 }));
    const ribbonMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.6 }));
    const brim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.52, 0.54, 0.038, 24)), strawMat);
    brim.position.set(0, 0.25, -0.02);
    brim.rotation.x = -0.1;
    const crown = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 0.2, 20)), strawMat);
    crown.position.set(0, 0.36, -0.02);
    crown.rotation.x = -0.1;
    const ribbon = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.31, 0.32, 0.055, 20)), ribbonMat);
    ribbon.position.set(0, 0.28, -0.02);
    ribbon.rotation.x = -0.1;
    headGroup.add(brim, crown, ribbon);
  } else if (config.hair === 'wizard') {
    const hatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.7 }));
    const hatBrim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.54, 0.56, 0.042, 24)), hatMat);
    hatBrim.position.set(0, 0.26, -0.02);
    const hatCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.3, 0.62, 16)), hatMat);
    hatCone.position.set(0, 0.56, -0.04);
    hatCone.rotation.x = -0.15;
    headGroup.add(hatBrim, hatCone);
  }

  // 8. Floating Nameplate Sprite
  const nameCanvas = document.createElement('canvas');
  nameCanvas.width = 512;
  nameCanvas.height = 72;
  drawNameplateCanvas(nameCanvas, name, config.outfitColor, false, false);
  const nameTex = new THREE.CanvasTexture(nameCanvas);
  nameTex.colorSpace = THREE.SRGBColorSpace;
  const nameMat = trackMat(
    new THREE.SpriteMaterial({
      map: nameTex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    }),
  );
  const nameSprite = new THREE.Sprite(nameMat);
  nameSprite.position.set(0, 2.38, 0);
  nameSprite.scale.set(2.2, 0.31, 1);
  nameSprite.visible = !isSelf;
  root.add(nameSprite);

  // 9. Floating Chat Bubble Sprite
  const chatCanvas = document.createElement('canvas');
  chatCanvas.width = 768;
  chatCanvas.height = 108;
  const chatTex = new THREE.CanvasTexture(chatCanvas);
  chatTex.colorSpace = THREE.SRGBColorSpace;
  const chatMat = trackMat(
    new THREE.SpriteMaterial({
      map: chatTex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    }),
  );
  const chatSprite = new THREE.Sprite(chatMat);
  chatSprite.position.set(0, 2.95, 0);
  chatSprite.scale.set(3.45, 0.49, 1);
  chatSprite.renderOrder = 10;
  chatSprite.visible = false;
  root.add(chatSprite);

  const dispose = () => {
    for (const d of disposables) d.dispose();
    nameTex.dispose();
    chatTex.dispose();
  };

  return {
    root,
    bodyPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    headGroup,
    mouthMesh,
    batGroup,
    acousticRing,
    acousticRingMat,
    nameSprite,
    nameCanvas,
    nameTex,
    chatSprite,
    chatCanvas,
    chatTex,
    chatExpiresAt: 0,
    configKey: avatarConfigKey(config),
    lastName: name,
    lastStage: false,
    lastSpeaking: false,
    walkPhase: Math.random() * Math.PI * 2,
    swingTimer: 0,
    hitTimer: 0,
    dispose,
  };
}

export function setAvatarChatBubble(rig: AvatarRig, text: string, accentColor: string) {
  drawChatBubbleCanvas(rig.chatCanvas, text, accentColor);
  rig.chatTex.needsUpdate = true;
  rig.chatSprite.visible = true;
  rig.chatExpiresAt = performance.now() + 5500;
}

export function animateAvatarRig(
  rig: AvatarRig,
  params: {
    speed: number;
    isAirborne: boolean;
    speaking: boolean;
    voiceLevel: number;
    emote: EmoteType;
    name: string;
    accentColor: string;
    isOnStage: boolean;
  },
  dt: number,
  elapsed: number,
) {
  if (
    rig.lastName !== params.name ||
    rig.lastStage !== params.isOnStage ||
    rig.lastSpeaking !== params.speaking
  ) {
    rig.lastName = params.name;
    rig.lastStage = params.isOnStage;
    rig.lastSpeaking = params.speaking;
    drawNameplateCanvas(
      rig.nameCanvas,
      params.name,
      params.accentColor,
      params.speaking,
      params.isOnStage,
    );
    rig.nameTex.needsUpdate = true;
  }

  if (rig.chatSprite.visible && performance.now() > rig.chatExpiresAt) {
    rig.chatSprite.visible = false;
  }

  const moving = params.speed > 0.35 && !params.isAirborne;
  if (moving) {
    rig.walkPhase += dt * (4.4 + params.speed * 1.15);
  }
  const swing = moving ? Math.sin(rig.walkPhase) * 0.65 : 0;
  const bob = moving ? Math.abs(Math.cos(rig.walkPhase)) * 0.055 : Math.sin(elapsed * 2.2) * 0.015;

  rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, swing, 12, dt);
  rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -swing, 12, dt);

  let targetLArmX = -swing * 0.65;
  let targetRArmX = swing * 0.55 - 0.35;
  let targetLArmZ = 0.14;
  let targetRArmZ = -0.16;
  let targetRArmY = 0;
  let headTiltZ = 0;
  let bodyY = bob;
  let torsoSpinY = 0;

  if (rig.swingTimer > 0) {
    rig.swingTimer = Math.max(0, rig.swingTimer - dt);
    const p = 1 - rig.swingTimer / 0.28;
    const arc = Math.sin(p * Math.PI);
    targetRArmX = -1.45;
    targetRArmY = THREE.MathUtils.lerp(-1.25, 1.45, p);
    targetRArmZ = -0.55 * arc;
    torsoSpinY = THREE.MathUtils.lerp(-0.35, 0.55, p);
  } else if (rig.hitTimer > 0) {
    rig.hitTimer = Math.max(0, rig.hitTimer - dt);
    const wobble = Math.sin(rig.hitTimer * 28) * 0.25;
    headTiltZ = wobble;
    bodyY += 0.06;
  } else if (params.emote === 'wave') {
    targetLArmX = -2.4;
    targetLArmZ = 0.35 + Math.sin(elapsed * 11) * 0.3;
    headTiltZ = 0.1;
  } else if (params.emote === 'dance') {
    bodyY += Math.abs(Math.sin(elapsed * 7.5)) * 0.12;
    targetLArmX = Math.sin(elapsed * 7.5) * 0.85 - 0.6;
    targetRArmX = -Math.sin(elapsed * 7.5) * 0.85 - 0.6;
    targetLArmZ = 0.5;
    targetRArmZ = -0.5;
    headTiltZ = Math.sin(elapsed * 3.75) * 0.16;
  } else if (params.emote === 'cheer') {
    bodyY += Math.abs(Math.sin(elapsed * 9)) * 0.14;
    targetLArmX = -2.6;
    targetRArmX = -2.6;
    targetLArmZ = 0.28;
    targetRArmZ = -0.28;
  }

  rig.leftArm.rotation.x = THREE.MathUtils.damp(rig.leftArm.rotation.x, targetLArmX, 16, dt);
  rig.rightArm.rotation.x = THREE.MathUtils.damp(rig.rightArm.rotation.x, targetRArmX, 20, dt);
  rig.rightArm.rotation.y = THREE.MathUtils.damp(rig.rightArm.rotation.y, targetRArmY, 22, dt);
  rig.leftArm.rotation.z = THREE.MathUtils.damp(rig.leftArm.rotation.z, targetLArmZ, 16, dt);
  rig.rightArm.rotation.z = THREE.MathUtils.damp(rig.rightArm.rotation.z, targetRArmZ, 16, dt);
  rig.headGroup.rotation.z = THREE.MathUtils.damp(rig.headGroup.rotation.z, headTiltZ, 12, dt);
  rig.bodyPivot.position.y = THREE.MathUtils.damp(rig.bodyPivot.position.y, bodyY, 14, dt);
  rig.bodyPivot.rotation.y = THREE.MathUtils.damp(rig.bodyPivot.rotation.y, torsoSpinY, 18, dt);

  const mouthOpen = params.speaking ? 0.55 + params.voiceLevel * 1.4 : 0.45;
  rig.mouthMesh.scale.y = THREE.MathUtils.damp(rig.mouthMesh.scale.y, mouthOpen, 18, dt);

  if (params.speaking || params.voiceLevel > 0.08) {
    const pulse = (elapsed * 2.4) % 1;
    const scale = 1.0 + pulse * (0.45 + params.voiceLevel * 0.7);
    rig.acousticRing.scale.set(scale, scale, 1);
    rig.acousticRingMat.opacity = (1 - pulse) * (0.38 + params.voiceLevel * 0.45);
  } else {
    rig.acousticRingMat.opacity = THREE.MathUtils.damp(rig.acousticRingMat.opacity, 0, 10, dt);
  }
}
