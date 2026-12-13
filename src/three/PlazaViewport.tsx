import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  JOUNIOR_AVATAR,
  type AvatarConfig,
  type CritterItem,
  type EmoteType,
  type PlayerState,
  type PlayerTransform,
} from '../types/room.ts';
import { voiceEngine } from '../audio/voiceEngine.ts';
import {
  animateAvatarRig,
  avatarConfigKey,
  buildAvatarRig,
  setAvatarChatBubble,
  type AvatarRig,
} from './avatarBuilder.ts';
import { createContactShadowTexture } from './proceduralTextures.ts';
import {
  buildPlazaWorld,
  groundHeightAt,
  isOnAcousticStage,
  resolveRoomCollisions,
  ROOM_HALF_D,
  ROOM_HALF_W,
  ROOM_HEIGHT,
} from './worldBuilder.ts';

export interface ViewportSnapshotProps {
  mode: 'lobby' | 'playing';
  customizing: boolean;
  selfId: string;
  selfName: string;
  selfAvatar: AvatarConfig;
  selfEmote: EmoteType;
  remotePlayers: Map<string, PlayerState>;
  critters: CritterItem[];
  joystickRef: { current: { x: number; y: number } };
  cameraDragRef: { current: { dx: number; dy: number } };
  jumpTriggerSeq: number;
  swingTriggerSeq: number;
  remoteSwingEvent: { playerId: string; seq: number } | null;
  knockbackEvent: { kx: number; kz: number; isSnake?: boolean; seq: number } | null;
  jouniorReaction: { mood: 'good' | 'bad' | 'emote'; text: string; emote: EmoteType; seq: number } | null;
  lastChatBubble: { senderId: string; text: string; seq: number } | null;
  lastBurstEvent: { x: number; y: number; z: number; color: string; seq: number } | null;
  onSelfMove: (pos: PlayerTransform, onStage: boolean) => void;
  onSelfVoiceUpdate: (speaking: boolean, level: number) => void;
  onSwingBat: (x: number, y: number, z: number, rotY: number) => void;
  onHitCritter: (critter: CritterItem) => void;
  onHitPlayer: (targetId: string, kx: number, kz: number) => void;
  onTogglePause: () => void;
}

const _moveDir = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _clickHit = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camSpherical = new THREE.Spherical();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function PlazaViewport(props: ViewportSnapshotProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const [contextLost, setContextLost] = useState(false);

  const lastBubbleSeqRef = useRef(0);
  const lastBurstSeqRef = useRef(0);
  const lastJumpSeqRef = useRef(0);
  const lastSwingSeqRef = useRef(0);
  const lastRemoteSwingSeqRef = useRef(0);
  const lastKnockbackSeqRef = useRef(0);
  const lastJouniorSeqRef = useRef(0);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const horizonHex = 0x3b4047;
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, 0.007);

    const computePortraitAwareFov = (w: number, h: number) => {
      const aspect = Math.max(1, w) / Math.max(1, h);
      if (aspect < 1) {
        // Widen vertical FOV on portrait phones so horizontal scene framing isn't overly zoomed in
        const targetHorizRad = THREE.MathUtils.degToRad(58);
        const vFovDeg = THREE.MathUtils.radToDeg(
          2 * Math.atan(Math.tan(targetHorizRad / 2) / Math.max(0.42, aspect)),
        );
        return THREE.MathUtils.clamp(vFovDeg, 58, 76);
      }
      return 56;
    };

    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    const initAspect = initW / initH;
    const camera = new THREE.PerspectiveCamera(
      computePortraitAwareFov(initW, initH),
      initAspect,
      0.1,
      120,
    );
    if (initAspect < 0.85) {
      camera.position.set(1.2, 3.6, 8.6);
    } else {
      camera.position.set(1.2, 3.2, 5.8);
    }

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Indoor Hall Overhead 3-Point Lighting Rig
    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x64748b, 1.08);
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xffffff, 1.35);
    sunLight.position.set(6, 10.2, 8);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 1;
    sunLight.shadow.camera.far = 42;
    sunLight.shadow.camera.left = -20;
    sunLight.shadow.camera.right = 20;
    sunLight.shadow.camera.top = 18;
    sunLight.shadow.camera.bottom = -18;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.65);
    fillLight.position.set(-10, 8, -9);
    scene.add(fillLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const contactShadowTex = createContactShadowTexture();
    const world = buildPlazaWorld(scene, maxAniso, isSoftwareGl);

    const controls = new OrbitControls(camera, renderer.domElement);
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = !isCoarsePointer;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.ROTATE,
    };
    controls.minDistance = 3.2;
    controls.maxDistance = 14.5;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minPolarAngle = 0.28;
    controls.target.set(1.6, 1.7, -3.5);

    let selfRig: AvatarRig = buildAvatarRig(
      propsRef.current.selfAvatar,
      propsRef.current.selfName,
      contactShadowTex,
      true,
      maxAniso,
    );
    scene.add(selfRig.root);

    // Always-nearby Host Companion: "Junior"
    const jouniorRig: AvatarRig = buildAvatarRig(
      JOUNIOR_AVATAR,
      'Junior',
      contactShadowTex,
      false,
      maxAniso,
    );
    jouniorRig.root.position.set(0.85, 0, -2.0);
    scene.add(jouniorRig.root);
    const jouniorState = {
      x: 0.85,
      y: 0,
      z: -2.0,
      rotY: 0.25,
      emote: 'wave' as EmoteType,
      emoteUntil: 0,
      speakUntil: 0,
      nextIdleQuipAt: 7,
    };

    const remoteRigs = new Map<
      string,
      {
        rig: AvatarRig;
        targetPos: THREE.Vector3;
        targetRotY: number;
        speed: number;
      }
    >();

    const selfPos = {
      x: 0,
      y: groundHeightAt(0, 0),
      z: 0,
      vy: 0,
      rotY: 0,
      vx: 0,
      vz: 0,
      isAirborne: false,
      onStage: true,
    };
    let clickTarget: { x: number; z: number } | null = null;
    let cameraShake = 0;
    let hitstopTimer = 0;
    let lastLobbyMode = true;
    let lastCustomizing = false;
    let lastLocalSwingAt = 0;
    let lastActiveMoveAt = 0;
    let wasMovingSent = false;

    const held = new Set<string>();
    let jumpBuffered = false;
    let swingBuffered = false;

    const isTypingInInput = () => {
      const el = document.activeElement;
      return (
        (el instanceof HTMLInputElement && el.type !== 'range' && el.type !== 'checkbox') ||
        el instanceof HTMLTextAreaElement
      );
    };

    const performSwing = () => {
      const now = performance.now();
      if (now - lastLocalSwingAt < 340) return;
      lastLocalSwingAt = now;
      selfRig.swingTimer = 0.28;
      voiceEngine.playBatWhoosh();

      const p = propsRef.current;
      p.onSwingBat(selfPos.x, selfPos.y, selfPos.z, selfPos.rotY);

      // Compute strike point slightly in front of the avatar
      const fwdX = Math.sin(selfPos.rotY);
      const fwdZ = Math.cos(selfPos.rotY);
      const strikeX = selfPos.x + fwdX * 1.15;
      const strikeZ = selfPos.z + fwdZ * 1.15;

      // 1. Check running mice, cockroaches & big snakes
      let hitAnything = false;
      for (const critter of p.critters) {
        const entry = world.critterMeshes.get(critter.id);
        const cx = entry ? entry.group.position.x : critter.x;
        const cz = entry ? entry.group.position.z : critter.z;
        const dist = Math.hypot(cx - strikeX, cz - strikeZ);
        const distBody = Math.hypot(cx - selfPos.x, cz - selfPos.z);
        const hitRadius = critter.kind === 'snake' ? 2.25 : 1.85;
        if (dist < hitRadius || distBody < hitRadius - 0.1) {
          hitAnything = true;
          hitstopTimer = critter.kind === 'snake' ? 0.06 : 0.045;
          cameraShake = critter.kind === 'snake' ? 0.3 : 0.22;
          voiceEngine.playCritterHit(critter.kind);
          const burstColor =
            critter.kind === 'mouse'
              ? '#f472b6'
              : critter.kind === 'snake'
                ? '#22c55e'
                : '#f59e0b';
          world.spawnBurst(cx, 0.35, cz, burstColor);
          p.onHitCritter(critter);
          break;
        }
      }

      // 2. Check rival players in range (PvP Bat Bash!)
      if (!hitAnything) {
        for (const [id, remote] of p.remotePlayers.entries()) {
          if (id === p.selfId) continue;
          const entry = remoteRigs.get(id);
          const rx = entry ? entry.rig.root.position.x : remote.pos.x;
          const rz = entry ? entry.rig.root.position.z : remote.pos.z;
          const dist = Math.hypot(rx - strikeX, rz - strikeZ);
          if (dist < 1.95 && Math.abs(selfPos.y - remote.pos.y) < 1.8) {
            hitstopTimer = 0.055;
            cameraShake = 0.28;
            voiceEngine.playPlayerBonk();
            world.spawnBurst(rx, remote.pos.y + 1.2, rz, '#ef4444');
            if (entry) entry.rig.hitTimer = 0.55;
            const dx = rx - selfPos.x;
            const dz = rz - selfPos.z;
            const len = Math.max(0.1, Math.hypot(dx, dz));
            p.onHitPlayer(id, (dx / len) * 9.5, (dz / len) * 9.5);
            break;
          }
        }
      }
    };

    const resolveKeyToken = (e: KeyboardEvent): string => {
      if (e.code) {
        if (
          e.code === 'KeyW' ||
          e.code === 'KeyA' ||
          e.code === 'KeyS' ||
          e.code === 'KeyD' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight' ||
          e.code === 'ShiftLeft' ||
          e.code === 'ShiftRight' ||
          e.code === 'Space' ||
          e.code === 'KeyF' ||
          e.code === 'KeyE'
        ) {
          return e.code;
        }
      }
      const k = e.key.toLowerCase();
      if (k === 'w') return 'KeyW';
      if (k === 'a') return 'KeyA';
      if (k === 's') return 'KeyS';
      if (k === 'd') return 'KeyD';
      if (k === 'arrowup') return 'ArrowUp';
      if (k === 'arrowdown') return 'ArrowDown';
      if (k === 'arrowleft') return 'ArrowLeft';
      if (k === 'arrowright') return 'ArrowRight';
      if (k === ' ' || k === 'spacebar') return 'Space';
      if (k === 'f') return 'KeyF';
      if (k === 'e') return 'KeyE';
      if (k === 'shift') return 'ShiftLeft';
      return e.code || k;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && propsRef.current.mode === 'playing') {
        propsRef.current.onTogglePause();
        return;
      }
      if (isTypingInInput()) return;
      const token = resolveKeyToken(e);
      if (
        propsRef.current.mode === 'playing' &&
        (token === 'Space' ||
          token === 'ArrowUp' ||
          token === 'ArrowDown' ||
          token === 'ArrowLeft' ||
          token === 'ArrowRight')
      ) {
        e.preventDefault();
      }
      held.add(token);
      if (token === 'Space' && !e.repeat && propsRef.current.mode === 'playing') {
        jumpBuffered = true;
      }
      if ((token === 'KeyF' || token === 'KeyE') && !e.repeat && propsRef.current.mode === 'playing') {
        swingBuffered = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      held.delete(resolveKeyToken(e));
    };
    const onBlur = () => {
      held.clear();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);

    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      if (document.activeElement instanceof HTMLElement && !isTypingInInput()) {
        document.activeElement.blur();
      }
      window.focus();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (propsRef.current.mode !== 'playing' || propsRef.current.customizing) return;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 6) return;

      // Right-click or Shift+Click walks; normal Left-Click swings bat AND walks if clicking far ground!
      const rect = renderer.domElement.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (_raycaster.ray.intersectPlane(_groundPlane, _clickHit)) {
        const dFromSelf = Math.hypot(_clickHit.x - selfPos.x, _clickHit.z - selfPos.z);
        if (dFromSelf < 3.4) {
          // Clicking near player or critters swings bat directly toward click!
          selfPos.rotY = Math.atan2(_clickHit.x - selfPos.x, _clickHit.z - selfPos.z);
          swingBuffered = true;
        } else if (
          Math.abs(_clickHit.x) < ROOM_HALF_W - 0.9 &&
          Math.abs(_clickHit.z) < ROOM_HALF_D - 0.9
        ) {
          clickTarget = { x: _clickHit.x, z: _clickHit.z };
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.fov = computePortraitAwareFov(w, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let lastNetMoveSent = 0;
    let lastVoiceSent = 0;
    let lastSpeaking = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.getElapsedTime();
      const p = propsRef.current;

      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - dt);
        renderer.render(scene, camera);
        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
        return;
      }

      // 1. Rebuild self avatar only if config changed
      const wantedKey = avatarConfigKey(p.selfAvatar);
      if (selfRig.configKey !== wantedKey) {
        const oldPos = selfRig.root.position.clone();
        const oldRot = selfRig.root.rotation.y;
        scene.remove(selfRig.root);
        selfRig.dispose();
        selfRig = buildAvatarRig(p.selfAvatar, p.selfName, contactShadowTex, true, maxAniso);
        selfRig.root.position.copy(oldPos);
        selfRig.root.rotation.y = oldRot;
        scene.add(selfRig.root);
      }

      // 2. External action triggers (Attack & Jump HUD buttons)
      if (p.jumpTriggerSeq !== lastJumpSeqRef.current) {
        lastJumpSeqRef.current = p.jumpTriggerSeq;
        if (p.mode === 'playing') jumpBuffered = true;
      }

      if (p.swingTriggerSeq !== lastSwingSeqRef.current) {
        lastSwingSeqRef.current = p.swingTriggerSeq;
        if (p.mode === 'playing') swingBuffered = true;
      }

      if (p.remoteSwingEvent && p.remoteSwingEvent.seq !== lastRemoteSwingSeqRef.current) {
        lastRemoteSwingSeqRef.current = p.remoteSwingEvent.seq;
        const entry = remoteRigs.get(p.remoteSwingEvent.playerId);
        if (entry) entry.rig.swingTimer = 0.28;
      }

      const nowMs = performance.now();

      if (p.knockbackEvent && p.knockbackEvent.seq !== lastKnockbackSeqRef.current) {
        lastKnockbackSeqRef.current = p.knockbackEvent.seq;
        selfPos.vx += p.knockbackEvent.kx;
        selfPos.vz += p.knockbackEvent.kz;
        selfPos.vy = 4.2;
        selfPos.isAirborne = true;
        selfRig.hitTimer = 0.55;
        cameraShake = 0.32;
        if (p.knockbackEvent.isSnake) {
          if (p.mode === 'playing' && !p.customizing && nowMs - lastActiveMoveAt < 800) {
            voiceEngine.playSnakeBite();
          }
        } else {
          voiceEngine.playPlayerBonk();
        }
      }

      if (p.jouniorReaction && p.jouniorReaction.seq !== lastJouniorSeqRef.current) {
        lastJouniorSeqRef.current = p.jouniorReaction.seq;
        jouniorState.emote = p.jouniorReaction.emote;
        jouniorState.emoteUntil = nowMs + 2800;
        jouniorState.speakUntil = nowMs + 2200;
        if (p.jouniorReaction.mood === 'bad') {
          jouniorRig.hitTimer = 0.45;
        }
        setAvatarChatBubble(jouniorRig, p.jouniorReaction.text, JOUNIOR_AVATAR.outfitColor);
      }

      // 3. Mode transitions
      const inLobby = p.mode === 'lobby';
      if (inLobby !== lastLobbyMode || p.customizing !== lastCustomizing) {
        if (!inLobby && lastLobbyMode) {
          selfPos.x = 0;
          selfPos.z = 5.5;
          selfPos.y = groundHeightAt(selfPos.x, selfPos.z, 0);
          selfPos.rotY = Math.PI;
          selfPos.vx = 0;
          selfPos.vz = 0;
          jouniorState.x = -2.2;
          jouniorState.z = 5.8;
          jouniorState.y = 0;
          clickTarget = null;
          const isNarrowViewport =
            renderer.domElement.clientWidth < renderer.domElement.clientHeight;
          camera.position.set(
            selfPos.x,
            selfPos.y + (isNarrowViewport ? 4.4 : 3.8),
            selfPos.z + (isNarrowViewport ? 9.8 : 7.2),
          );
          setAvatarChatBubble(
            jouniorRig,
            'Hi Senior! Bash rats, roaches & dodge snakes!',
            JOUNIOR_AVATAR.outfitColor,
          );
          jouniorState.speakUntil = nowMs + 2600;
          jouniorState.emote = 'wave';
          jouniorState.emoteUntil = nowMs + 2500;
        }
        lastLobbyMode = inLobby;
        lastCustomizing = p.customizing;
      }

      // 4. Local voice level
      const voiceLevel = voiceEngine.getVoiceLevel();
      const speaking = voiceLevel > 0.06;
      if (speaking !== lastSpeaking || (speaking && nowMs - lastVoiceSent > 140)) {
        lastSpeaking = speaking;
        lastVoiceSent = nowMs;
        p.onSelfVoiceUpdate(speaking, voiceLevel);
      }

      // 5. Movement & Bat Combat
      let moveSpeed = 0;
      if (inLobby || p.customizing) {
        selfPos.vx = 0;
        selfPos.vz = 0;
        if (wasMovingSent) {
          wasMovingSent = false;
          p.onSelfMove(
            {
              x: Number(selfPos.x.toFixed(2)),
              y: Number(selfPos.y.toFixed(2)),
              z: Number(selfPos.z.toFixed(2)),
              rotY: Number(selfPos.rotY.toFixed(2)),
              vx: 0,
              vz: 0,
            },
            selfPos.onStage,
          );
        }
        if (inLobby) {
          selfPos.x = 2.45;
          selfPos.z = -1.6;
          selfPos.y = groundHeightAt(selfPos.x, selfPos.z, 0);
          selfPos.rotY = Math.sin(elapsed * 0.45) * 0.35 - 0.35;
          _desiredTarget.set(1.5, selfPos.y + 1.45, -3.5);
          controls.target.lerp(_desiredTarget, 1 - Math.exp(-6 * dt));
        } else {
          _desiredTarget.set(selfPos.x, selfPos.y + 1.15, selfPos.z);
          controls.target.lerp(_desiredTarget, 1 - Math.exp(-8 * dt));
        }
      } else {
        if (swingBuffered) {
          swingBuffered = false;
          performSwing();
        }

        let inputZ = 0;
        let inputX = 0;
        if (held.has('KeyW') || held.has('ArrowUp')) inputZ += 1;
        if (held.has('KeyS') || held.has('ArrowDown')) inputZ -= 1;
        if (held.has('KeyD') || held.has('ArrowRight')) inputX += 1;
        if (held.has('KeyA') || held.has('ArrowLeft')) inputX -= 1;

        const joy = p.joystickRef.current;
        if (Math.hypot(joy.x, joy.y) > 0.08) {
          inputX += joy.x;
          inputZ += joy.y;
        }

        let analogScale = 1;
        if (Math.abs(inputX) > 0.001 || Math.abs(inputZ) > 0.001) {
          clickTarget = null;
          camera.getWorldDirection(_camFwd);
          _camFwd.y = 0;
          if (_camFwd.lengthSq() < 0.001) _camFwd.set(0, 0, -1);
          _camFwd.normalize();
          _camRight.set(-_camFwd.z, 0, _camFwd.x);

          _moveDir.set(0, 0, 0);
          _moveDir.addScaledVector(_camFwd, inputZ);
          _moveDir.addScaledVector(_camRight, inputX);
          const rawMag = _moveDir.length();
          if (rawMag > 0.001) {
            analogScale = Math.min(1, rawMag);
            _moveDir.divideScalar(rawMag);
          }
        } else if (clickTarget) {
          const dx = clickTarget.x - selfPos.x;
          const dz = clickTarget.z - selfPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.35) {
            clickTarget = null;
            _moveDir.set(0, 0, 0);
          } else {
            _moveDir.set(dx / dist, 0, dz / dist);
          }
        } else {
          _moveDir.set(0, 0, 0);
        }

        const isSprinting = held.has('ShiftLeft') || held.has('ShiftRight');
        const maxSpeed = (isSprinting ? 8.2 : 5.6) * analogScale;

        if (_moveDir.lengthSq() > 0.001) {
          lastActiveMoveAt = nowMs;
          selfPos.vx = THREE.MathUtils.damp(selfPos.vx, _moveDir.x * maxSpeed, 14, dt);
          selfPos.vz = THREE.MathUtils.damp(selfPos.vz, _moveDir.z * maxSpeed, 14, dt);
          const targetAngle = Math.atan2(_moveDir.x, _moveDir.z);
          let diff = targetAngle - selfPos.rotY;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          selfPos.rotY += diff * (1 - Math.exp(-13 * dt));
        } else {
          selfPos.vx = THREE.MathUtils.damp(selfPos.vx, 0, 12, dt);
          selfPos.vz = THREE.MathUtils.damp(selfPos.vz, 0, 12, dt);
          if (Math.hypot(selfPos.vx, selfPos.vz) < 0.2) {
            selfPos.vx = 0;
            selfPos.vz = 0;
          }
        }

        selfPos.x += selfPos.vx * dt;
        selfPos.z += selfPos.vz * dt;

        resolveRoomCollisions(selfPos);

        const floorY = groundHeightAt(selfPos.x, selfPos.z, selfPos.y);
        if (jumpBuffered && !selfPos.isAirborne) {
          selfPos.vy = 6.9;
          selfPos.isAirborne = true;
          voiceEngine.playJumpSfx();
        }
        jumpBuffered = false;

        selfPos.vy -= 19.5 * dt;
        selfPos.y += selfPos.vy * dt;
        if (selfPos.y <= floorY) {
          selfPos.y = floorY;
          selfPos.vy = 0;
          selfPos.isAirborne = false;
        } else if (selfPos.y > floorY + 0.08) {
          selfPos.isAirborne = true;
        }

        moveSpeed = Math.hypot(selfPos.vx, selfPos.vz);
        selfPos.onStage = isOnAcousticStage(selfPos.x, selfPos.z);

        _desiredTarget.set(selfPos.x, selfPos.y + 1.35, selfPos.z);
        const deltaTarget = _desiredTarget.clone().sub(controls.target);
        deltaTarget.multiplyScalar(1 - Math.exp(-10 * dt));
        controls.target.add(deltaTarget);
        camera.position.add(deltaTarget);

        if (cameraShake > 0.002) {
          camera.position.x += (Math.random() - 0.5) * cameraShake;
          camera.position.y += (Math.random() - 0.5) * cameraShake * 0.7;
          cameraShake *= Math.exp(-14 * dt);
        } else {
          cameraShake = 0;
        }

        const isMovingNow = nowMs - lastActiveMoveAt < 280 && moveSpeed > 0.45;
        if (nowMs - lastNetMoveSent > 65 || (wasMovingSent && !isMovingNow)) {
          lastNetMoveSent = nowMs;
          wasMovingSent = isMovingNow;
          p.onSelfMove(
            {
              x: Number(selfPos.x.toFixed(2)),
              y: Number(selfPos.y.toFixed(2)),
              z: Number(selfPos.z.toFixed(2)),
              rotY: Number(selfPos.rotY.toFixed(2)),
              vx: isMovingNow ? Number(selfPos.vx.toFixed(2)) : 0,
              vz: isMovingNow ? Number(selfPos.vz.toFixed(2)) : 0,
            },
            selfPos.onStage,
          );
        }
      }

      selfRig.root.position.set(selfPos.x, selfPos.y, selfPos.z);
      selfRig.root.rotation.y = selfPos.rotY;
      animateAvatarRig(
        selfRig,
        {
          speed: moveSpeed,
          isAirborne: selfPos.isAirborne,
          speaking,
          voiceLevel,
          emote: p.selfEmote,
          name: p.selfName,
          accentColor: p.selfAvatar.outfitColor,
          isOnStage: selfPos.onStage,
        },
        dt,
        elapsed,
      );

      // Update Always-Nearby Host Companion: "Jounior"
      let jouniorSpeed = 0;
      if (inLobby) {
        jouniorState.x = 0.75;
        jouniorState.z = -1.9;
        jouniorState.y = 0;
        jouniorState.rotY = 0.25 + Math.sin(elapsed * 0.6) * 0.25;
        jouniorState.emote = 'wave';
      } else {
        const flankAngle = selfPos.rotY + Math.PI * 0.72;
        const desiredX = selfPos.x + Math.sin(flankAngle) * 2.35;
        const desiredZ = selfPos.z + Math.cos(flankAngle) * 2.35;
        const jdx = desiredX - jouniorState.x;
        const jdz = desiredZ - jouniorState.z;
        const jDist = Math.hypot(jdx, jdz);
        if (jDist > 0.65) {
          const stepSpd = Math.min(5.2, jDist * 2.4);
          jouniorState.x += (jdx / jDist) * stepSpd * dt;
          jouniorState.z += (jdz / jDist) * stepSpd * dt;
          resolveRoomCollisions(jouniorState);
          jouniorSpeed = stepSpd;
          const targetRot = Math.atan2(jdx, jdz);
          let rDiff = targetRot - jouniorState.rotY;
          while (rDiff > Math.PI) rDiff -= Math.PI * 2;
          while (rDiff < -Math.PI) rDiff += Math.PI * 2;
          jouniorState.rotY += rDiff * (1 - Math.exp(-10 * dt));
        } else {
          const lookToPlayer = Math.atan2(selfPos.x - jouniorState.x, selfPos.z - jouniorState.z);
          let rDiff = lookToPlayer - jouniorState.rotY;
          while (rDiff > Math.PI) rDiff -= Math.PI * 2;
          while (rDiff < -Math.PI) rDiff += Math.PI * 2;
          jouniorState.rotY += rDiff * (1 - Math.exp(-6 * dt));
        }
        if (elapsed > jouniorState.nextIdleQuipAt && nowMs > jouniorState.emoteUntil) {
          jouniorState.nextIdleQuipAt = elapsed + 13 + Math.random() * 6;
          const idleQuips = [
            { text: 'Senior! Bash rats & roaches for points!', emote: 'cheer' as EmoteType },
            { text: 'Careful Senior, snakes bite when you move!', emote: 'wave' as EmoteType },
            { text: 'Nice moves Senior! Keep going!', emote: 'dance' as EmoteType },
          ];
          const q = idleQuips[Math.floor(Math.random() * idleQuips.length)];
          jouniorState.emote = q.emote;
          jouniorState.emoteUntil = nowMs + 2400;
          jouniorState.speakUntil = nowMs + 2200;
          setAvatarChatBubble(jouniorRig, q.text, JOUNIOR_AVATAR.outfitColor);
        }
      }
      jouniorRig.root.position.set(jouniorState.x, jouniorState.y, jouniorState.z);
      jouniorRig.root.rotation.y = jouniorState.rotY;
      const activeJouniorEmote: EmoteType =
        inLobby || nowMs < jouniorState.emoteUntil ? jouniorState.emote : 'none';
      const jouniorTalking = nowMs < jouniorState.speakUntil;
      animateAvatarRig(
        jouniorRig,
        {
          speed: jouniorSpeed,
          isAirborne: false,
          speaking: jouniorTalking,
          voiceLevel: jouniorTalking ? 0.55 + Math.sin(elapsed * 16) * 0.25 : 0,
          emote: activeJouniorEmote,
          name: 'Junior',
          accentColor: JOUNIOR_AVATAR.outfitColor,
          isOnStage: false,
        },
        dt,
        elapsed,
      );

      camera.getWorldDirection(_camFwd);
      voiceEngine.updateListener(
        selfPos.x,
        selfPos.y + 1.45,
        selfPos.z,
        _camFwd.x,
        _camFwd.y,
        _camFwd.z,
      );

      let totalRoomEnergy = speaking ? voiceLevel : 0;
      const activeRemoteIds = new Set<string>();
      for (const [id, remote] of p.remotePlayers.entries()) {
        if (id === p.selfId) continue;
        activeRemoteIds.add(id);

        let entry = remoteRigs.get(id);
        const cfgKey = avatarConfigKey(remote.avatar);
        if (!entry) {
          const rig = buildAvatarRig(remote.avatar, remote.name, contactShadowTex, false, maxAniso);
          rig.root.position.set(remote.pos.x, remote.pos.y, remote.pos.z);
          rig.root.rotation.y = remote.pos.rotY;
          scene.add(rig.root);
          entry = {
            rig,
            targetPos: new THREE.Vector3(remote.pos.x, remote.pos.y, remote.pos.z),
            targetRotY: remote.pos.rotY,
            speed: 0,
          };
          remoteRigs.set(id, entry);
        } else if (entry.rig.configKey !== cfgKey) {
          scene.remove(entry.rig.root);
          entry.rig.dispose();
          entry.rig = buildAvatarRig(remote.avatar, remote.name, contactShadowTex, false, maxAniso);
          entry.rig.root.position.copy(entry.targetPos);
          scene.add(entry.rig.root);
        }

        entry.targetPos.set(remote.pos.x, remote.pos.y, remote.pos.z);
        entry.targetRotY = remote.pos.rotY;
        const dx = entry.targetPos.x - entry.rig.root.position.x;
        const dz = entry.targetPos.z - entry.rig.root.position.z;
        entry.speed = Math.min(8.5, Math.hypot(dx, dz) / Math.max(dt, 0.016));

        entry.rig.root.position.x = THREE.MathUtils.damp(
          entry.rig.root.position.x,
          entry.targetPos.x,
          12,
          dt,
        );
        entry.rig.root.position.y = THREE.MathUtils.damp(
          entry.rig.root.position.y,
          entry.targetPos.y,
          14,
          dt,
        );
        entry.rig.root.position.z = THREE.MathUtils.damp(
          entry.rig.root.position.z,
          entry.targetPos.z,
          12,
          dt,
        );

        let rDiff = entry.targetRotY - entry.rig.root.rotation.y;
        while (rDiff > Math.PI) rDiff -= Math.PI * 2;
        while (rDiff < -Math.PI) rDiff += Math.PI * 2;
        entry.rig.root.rotation.y += rDiff * (1 - Math.exp(-12 * dt));

        const activeEmote: EmoteType =
          remote.emote !== 'none' && Date.now() < remote.emoteUntil ? remote.emote : 'none';

        animateAvatarRig(
          entry.rig,
          {
            speed: entry.speed,
            isAirborne: remote.pos.y > groundHeightAt(remote.pos.x, remote.pos.z) + 0.12,
            speaking: remote.speaking,
            voiceLevel: remote.voiceLevel,
            emote: activeEmote,
            name: remote.name,
            accentColor: remote.avatar.outfitColor,
            isOnStage: remote.isOnStage,
          },
          dt,
          elapsed,
        );

        voiceEngine.updatePeerSpatial(
          id,
          entry.rig.root.position.x,
          entry.rig.root.position.y,
          entry.rig.root.position.z,
          remote.isOnStage,
        );
        if (remote.speaking) totalRoomEnergy += remote.voiceLevel;
      }

      for (const [id, entry] of remoteRigs.entries()) {
        if (!activeRemoteIds.has(id)) {
          scene.remove(entry.rig.root);
          entry.rig.dispose();
          remoteRigs.delete(id);
        }
      }

      if (p.lastChatBubble && p.lastChatBubble.seq !== lastBubbleSeqRef.current) {
        lastBubbleSeqRef.current = p.lastChatBubble.seq;
        if (p.lastChatBubble.senderId === p.selfId) {
          setAvatarChatBubble(selfRig, p.lastChatBubble.text, p.selfAvatar.outfitColor);
        } else {
          const target = remoteRigs.get(p.lastChatBubble.senderId);
          const playerData = p.remotePlayers.get(p.lastChatBubble.senderId);
          if (target && playerData) {
            setAvatarChatBubble(
              target.rig,
              p.lastChatBubble.text,
              playerData.avatar.outfitColor,
            );
          }
        }
      }

      if (p.lastBurstEvent && p.lastBurstEvent.seq !== lastBurstSeqRef.current) {
        lastBurstSeqRef.current = p.lastBurstEvent.seq;
        world.spawnBurst(
          p.lastBurstEvent.x,
          p.lastBurstEvent.y,
          p.lastBurstEvent.z,
          p.lastBurstEvent.color,
        );
      }

      world.syncCritters(p.critters, dt);
      world.update(dt, elapsed, Math.min(1, totalRoomEnergy));

      // Free Fire-style: dragging the Fire/Attack button rotates the camera view
      const drag = p.cameraDragRef.current;
      if (Math.abs(drag.dx) > 0.01 || Math.abs(drag.dy) > 0.01) {
        const dragScale = 1 / Math.max(320, renderer.domElement.clientHeight);
        _camOffset.copy(camera.position).sub(controls.target);
        _camSpherical.setFromVector3(_camOffset);
        _camSpherical.theta -= drag.dx * 3.8 * dragScale;
        _camSpherical.phi = THREE.MathUtils.clamp(
          _camSpherical.phi - drag.dy * 2.6 * dragScale,
          controls.minPolarAngle,
          controls.maxPolarAngle,
        );
        _camOffset.setFromSpherical(_camSpherical);
        camera.position.copy(controls.target).add(_camOffset);
        drag.dx = 0;
        drag.dy = 0;
      }

      controls.update();
      camera.position.x = THREE.MathUtils.clamp(camera.position.x, -ROOM_HALF_W + 0.65, ROOM_HALF_W - 0.65);
      camera.position.z = THREE.MathUtils.clamp(camera.position.z, -ROOM_HALF_D + 0.65, ROOM_HALF_D - 0.65);
      camera.position.y = THREE.MathUtils.clamp(camera.position.y, 0.65, ROOM_HEIGHT - 0.55);
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      controls.dispose();
      selfRig.dispose();
      jouniorRig.dispose();
      for (const entry of remoteRigs.values()) entry.rig.dispose();
      remoteRigs.clear();
      world.dispose();
      contactShadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#1e242c]">
      <div ref={mountRef} className="w-full h-full" />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0b0e14] text-slate-200 z-50">
          <div className="max-w-sm text-center p-6 border border-slate-800 rounded-xl bg-[#121722]">
            <p className="font-display text-lg font-semibold">3D Graphics Context Paused</p>
            <p className="text-sm text-slate-400 mt-1">
              Restoring WebGL rendering surface automatically.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
