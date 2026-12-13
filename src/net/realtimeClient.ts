import Peer, { type DataConnection, type MediaConnection } from 'peerjs';
import type {
  AvatarConfig,
  ChatMessage,
  ClientWsMessage,
  CritterItem,
  CritterKind,
  GameStanding,
  GameState,
  PlayerState,
  PlayerTransform,
  ServerWsMessage,
  VoiceEffectType,
} from '../types/room.ts';
import { voiceEngine } from '../audio/voiceEngine.ts';

export type ConnectionMode = 'connecting' | 'live' | 'local-fallback' | 'disconnected';

interface PeerConnState {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  polite: boolean;
}

interface P2pHostRoom {
  players: Map<string, PlayerState>;
  conns: Map<string, DataConnection>;
  messages: ChatMessage[];
  game: GameState;
  gameInterval: ReturnType<typeof setInterval> | null;
  critterInterval: ReturnType<typeof setInterval> | null;
  hitCooldowns: Map<string, number>;
  snakeCooldowns: Map<string, number>;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const PEER_OPTIONS = {
  host: '0.peerjs.com',
  port: 443,
  path: '/',
  secure: true,
  debug: 0,
  config: RTC_CONFIG,
};

function toHostPeerId(roomId: string): string {
  const slug =
    roomId
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .slice(0, 16) || '404';
  return `echoplaza_v2_${slug}_host`;
}

function makeGuestPeerId(): string {
  return `ep_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

function nextLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function createRoomCritter(forceKind?: CritterKind): CritterItem {
  const roll = Math.random();
  const kind: CritterKind =
    forceKind ?? (roll < 0.4 ? 'mouse' : roll < 0.8 ? 'cockroach' : 'snake');
  const x = (Math.random() - 0.5) * 28;
  const z = (Math.random() - 0.5) * 24;
  const speed = kind === 'mouse' ? 4.4 : kind === 'snake' ? 4.1 : 3.6;
  const moveAngle = Math.random() * Math.PI * 2;
  const vx = Math.cos(moveAngle) * speed;
  const vz = Math.sin(moveAngle) * speed;
  return {
    id: nextLocalId('crt'),
    kind,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    vx: Number(vx.toFixed(2)),
    vz: Number(vz.toFixed(2)),
    rotY: Number(Math.atan2(vx, vz).toFixed(2)),
    value: kind === 'snake' ? 50 : kind === 'mouse' ? 25 : 15,
  };
}

function createInitialHostCritters(): CritterItem[] {
  const list: CritterItem[] = [];
  for (let i = 0; i < 5; i += 1) list.push(createRoomCritter('mouse'));
  for (let i = 0; i < 5; i += 1) list.push(createRoomCritter('cockroach'));
  for (let i = 0; i < 3; i += 1) list.push(createRoomCritter('snake'));
  return list;
}

export class RealtimeRoomClient {
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private peerConns = new Map<string, PeerConnState>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionalClose = false;

  // Serverless P2P (PeerJS) state for static hosting like Vercel
  private p2pPeer: Peer | null = null;
  private p2pIsHost = false;
  private p2pHostConn: DataConnection | null = null;
  private p2pRoom: P2pHostRoom | null = null;
  private p2pMediaConns = new Map<string, MediaConnection>();
  private p2pWatchdog: ReturnType<typeof setTimeout> | null = null;
  private migrationTimer: ReturnType<typeof setTimeout> | null = null;
  private snapshotPlayers = new Map<string, PlayerState>();
  private snapshotMessages: ChatMessage[] = [];
  private snapshotGame: GameState = {
    phase: 'idle',
    timeLeft: 60,
    duration: 60,
    critters: [],
    standings: [],
  };
  private unloadHandler: (() => void) | null = null;

  private selfId = '';
  private currentRoomId = '';
  private currentName = '';
  private currentAvatar: AvatarConfig | null = null;
  private currentVoiceEffect: VoiceEffectType = 'natural';

  private onServerMessage: (msg: ServerWsMessage) => void;
  private onModeChange: (mode: ConnectionMode) => void;

  constructor(
    onServerMessage: (msg: ServerWsMessage) => void,
    onModeChange: (mode: ConnectionMode) => void,
  ) {
    this.onServerMessage = onServerMessage;
    this.onModeChange = onModeChange;
  }

  public connectAndJoin(
    roomId: string,
    name: string,
    avatar: AvatarConfig,
    voiceEffect: VoiceEffectType,
  ) {
    this.intentionalClose = false;
    this.currentRoomId = roomId.trim().toUpperCase() || '404';
    this.currentName = name;
    this.currentAvatar = avatar;
    this.currentVoiceEffect = voiceEffect;
    this.snapshotPlayers.clear();
    this.snapshotMessages = [];
    this.snapshotGame = { phase: 'idle', timeLeft: 60, duration: 60, critters: [], standings: [] };

    void this.chooseAndConnect();
  }

  private async chooseAndConnect() {
    this.cleanupTransport();
    this.onModeChange('connecting');

    const customUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (customUrl && customUrl.trim()) {
      this.openSocket(customUrl.trim());
      return;
    }

    // Check if an Express + WebSocket backend is serving on the same origin
    const hasBackend = await this.probeBackendHealth();
    if (this.intentionalClose) return;

    if (hasBackend) {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      this.openSocket(`${proto}//${window.location.host}/ws`);
    } else {
      // Static host (Vercel / GitHub Pages / Netlify): run zero-config cross-device PeerJS room
      this.startP2pSession(false, 0);
    }
  }

  private async probeBackendHealth(): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1100);
    try {
      const res = await fetch('/api/health', { signal: controller.signal });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        return false;
      }
      const data = (await res.json()) as { ok?: boolean };
      return Boolean(data?.ok);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // ==================== WEBSOCKET MODE ====================

  private openSocket(wsUrl: string) {
    this.cleanupTransport();
    this.onModeChange('connecting');

    let opened = false;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    const fallbackTimer = setTimeout(() => {
      if (!opened && !this.intentionalClose) {
        ws.close();
        this.startP2pSession(false, 0);
      }
    }, 3000);

    ws.onopen = () => {
      opened = true;
      clearTimeout(fallbackTimer);
      this.onModeChange('live');
      if (this.currentAvatar) {
        this.send({
          type: 'room:join',
          roomId: this.currentRoomId,
          name: this.currentName,
          avatar: this.currentAvatar,
          voiceEffect: this.currentVoiceEffect,
        });
      }
    };

    ws.onmessage = (event) => {
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerWsMessage;
      } catch {
        return;
      }
      this.handleWsIncomingMessage(msg);
    };

    ws.onerror = () => {
      if (!opened && !this.intentionalClose) {
        clearTimeout(fallbackTimer);
        this.startP2pSession(false, 0);
      }
    };

    ws.onclose = () => {
      clearTimeout(fallbackTimer);
      if (this.intentionalClose) return;
      if (opened) {
        this.onModeChange('disconnected');
        this.reconnectTimer = setTimeout(() => {
          this.openSocket(wsUrl);
        }, 2000);
      }
    };
  }

  private handleWsIncomingMessage(msg: ServerWsMessage) {
    if (msg.type === 'room:joined') {
      this.selfId = msg.selfId;
      for (const peer of msg.players) {
        if (peer.id !== this.selfId) {
          this.ensureRtcPeer(peer.id);
        }
      }
    } else if (msg.type === 'player:joined') {
      if (msg.player.id !== this.selfId) {
        this.ensureRtcPeer(msg.player.id);
      }
    } else if (msg.type === 'player:left') {
      this.closeRtcPeer(msg.playerId);
    } else if (msg.type === 'rtc:signal') {
      void this.handleRtcSignal(msg.fromId, msg.signal);
      return;
    }

    this.onServerMessage(msg);
  }

  // ==================== SERVERLESS P2P (VERCEL) MODE ====================

  private startP2pSession(isMigration: boolean, retryCount: number) {
    if (this.intentionalClose) return;
    this.cleanupP2p();
    this.onModeChange('connecting');

    const hostPeerId = toHostPeerId(this.currentRoomId);
    let settled = false;

    let candidatePeer: Peer;
    try {
      candidatePeer = new Peer(hostPeerId, PEER_OPTIONS);
    } catch {
      this.activateLocalFallback();
      return;
    }

    this.p2pPeer = candidatePeer;
    this.installUnloadCleanup();

    this.p2pWatchdog = setTimeout(() => {
      if (!settled && !this.intentionalClose && this.p2pPeer === candidatePeer) {
        settled = true;
        candidatePeer.destroy();
        this.p2pPeer = null;
        this.activateLocalFallback();
      }
    }, 6500);

    candidatePeer.on('open', (id) => {
      if (settled || this.intentionalClose || this.p2pPeer !== candidatePeer) return;
      settled = true;
      if (this.p2pWatchdog) {
        clearTimeout(this.p2pWatchdog);
        this.p2pWatchdog = null;
      }
      this.becomeP2pHost(candidatePeer, id, isMigration);
    });

    candidatePeer.on('error', (err) => {
      if (settled || this.intentionalClose || this.p2pPeer !== candidatePeer) return;
      settled = true;
      if (this.p2pWatchdog) {
        clearTimeout(this.p2pWatchdog);
        this.p2pWatchdog = null;
      }
      candidatePeer.destroy();
      this.p2pPeer = null;

      if (err.type === 'unavailable-id') {
        // Another user already hosts this room on PeerJS -> join as a Guest
        this.connectAsP2pGuest(hostPeerId, isMigration, retryCount);
      } else {
        this.activateLocalFallback();
      }
    });
  }

  private becomeP2pHost(peer: Peer, hostId: string, isMigration: boolean) {
    this.p2pIsHost = true;
    this.selfId = hostId;

    const existingMsgs: ChatMessage[] =
      isMigration && this.snapshotMessages.length > 0
        ? [...this.snapshotMessages]
        : [
            {
              id: nextLocalId('sys'),
              senderId: 'system',
              senderName: 'SENIOR Room',
              accentColor: '#16a34a',
              text: `Room ${this.currentRoomId} is live! Share the invite link so friends can bash mice (+25), roaches (+15), and big snakes (+50)!`,
              timestamp: Date.now(),
              isSystem: true,
            },
          ];

    const restoredGame: GameState =
      isMigration && this.snapshotGame.critters.length > 0
        ? {
            ...this.snapshotGame,
            phase: 'playing',
            critters: [...this.snapshotGame.critters],
            standings: [...this.snapshotGame.standings],
          }
        : {
            phase: 'playing',
            timeLeft: 0,
            duration: 0,
            critters: createInitialHostCritters(),
            standings: [],
          };

    const hostRoom: P2pHostRoom = {
      players: new Map(),
      conns: new Map(),
      messages: existingMsgs,
      game: restoredGame,
      gameInterval: null,
      critterInterval: null,
      hitCooldowns: new Map(),
      snakeCooldowns: new Map(),
    };
    this.p2pRoom = hostRoom;

    const prevSelf = this.snapshotPlayers.get(hostId);
    const spawnAngle = Math.random() * Math.PI * 2;
    const spawnR = 7.2 + Math.random() * 2.5;
    const selfPlayer: PlayerState = {
      id: hostId,
      name: this.currentName,
      avatar: this.currentAvatar!,
      pos: prevSelf?.pos ?? {
        x: Number((Math.cos(spawnAngle) * spawnR).toFixed(2)),
        y: 0,
        z: Number((Math.sin(spawnAngle) * spawnR).toFixed(2)),
        rotY: Number((spawnAngle + Math.PI).toFixed(2)),
        vx: 0,
        vz: 0,
      },
      emote: 'none',
      emoteUntil: 0,
      speaking: false,
      voiceLevel: 0,
      voiceEffect: this.currentVoiceEffect,
      score: prevSelf?.score ?? 0,
      isOnStage: prevSelf?.isOnStage ?? false,
      swingSeq: 0,
    };
    hostRoom.players.set(hostId, selfPlayer);
    hostRoom.game.standings = this.computeHostStandings(hostRoom);

    this.startHostGameIntervals(hostRoom);

    this.attachPeerCallListener(peer);

    peer.on('connection', (conn) => {
      this.handleGuestDataConnection(peer, hostRoom, conn);
    });

    this.onModeChange('live');
    this.handleP2pIncomingMessage({
      type: 'room:joined',
      selfId: hostId,
      roomId: this.currentRoomId,
      players: Array.from(hostRoom.players.values()),
      messages: hostRoom.messages,
      game: hostRoom.game,
    });
  }

  private handleGuestDataConnection(peer: Peer, room: P2pHostRoom, conn: DataConnection) {
    const guestId = conn.peer;
    room.conns.set(guestId, conn);

    conn.on('data', (raw) => {
      if (this.p2pPeer !== peer || this.p2pRoom !== room) return;
      const msg = raw as ClientWsMessage;
      if (!msg || typeof msg.type !== 'string') return;
      this.hostProcessClientMessage(guestId, msg, conn);
    });

    const onDisconnect = () => {
      if (this.p2pRoom !== room) return;
      room.conns.delete(guestId);
      const removed = room.players.get(guestId);
      room.players.delete(guestId);
      room.snakeCooldowns.delete(guestId);
      if (removed) {
        this.hostEmitAll(room, { type: 'player:left', playerId: guestId });
        const sysMsg: ChatMessage = {
          id: nextLocalId('sys'),
          senderId: 'system',
          senderName: 'Forest Plaza',
          accentColor: '#64748b',
          text: `${removed.name} left the clearing.`,
          timestamp: Date.now(),
          isSystem: true,
        };
        room.messages = [...room.messages.slice(-49), sysMsg];
        this.hostEmitAll(room, { type: 'chat:message', message: sysMsg });
      }
    };

    conn.on('close', onDisconnect);
    conn.on('error', onDisconnect);
  }

  private computeHostStandings(room: P2pHostRoom): GameStanding[] {
    return Array.from(room.players.values())
      .map((p) => ({
        id: p.id,
        name: p.name,
        accentColor: p.avatar.outfitColor,
        score: p.score,
      }))
      .sort((a, b) => b.score - a.score);
  }

  private stopHostGameIntervals(room: P2pHostRoom) {
    if (room.gameInterval) {
      clearInterval(room.gameInterval);
      room.gameInterval = null;
    }
    if (room.critterInterval) {
      clearInterval(room.critterInterval);
      room.critterInterval = null;
    }
  }

  private stepHostCritters(room: P2pHostRoom, dt: number) {
    const now = Date.now();
    for (const c of room.game.critters) {
      if (c.kind === 'snake') {
        let nearest: PlayerState | null = null;
        let nearestDist = 13;
        for (const p of room.players.values()) {
          const pSpeed = Math.hypot(p.pos.vx, p.pos.vz);
          if (p.pos.y >= 0.5 || pSpeed < 0.45) continue;
          const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
          if (d < nearestDist) {
            nearestDist = d;
            nearest = p;
          }
        }

        if (nearest) {
          const dx = nearest.pos.x - c.x;
          const dz = nearest.pos.z - c.z;
          const d = Math.max(0.001, Math.hypot(dx, dz));
          const speed = 4.1;
          c.vx = Number(((dx / d) * speed).toFixed(2));
          c.vz = Number(((dz / d) * speed).toFixed(2));

          if (d < 1.25) {
            const lastBite = room.snakeCooldowns.get(nearest.id) ?? 0;
            if (now - lastBite >= 2100) {
              room.snakeCooldowns.set(nearest.id, now);
              nearest.score = Math.max(0, nearest.score - 10);
              room.game.standings = this.computeHostStandings(room);
              const kx = Number(((dx / d) * 9.5).toFixed(2));
              const kz = Number(((dz / d) * 9.5).toFixed(2));
              c.vx = Number(((-dx / d) * 3.4).toFixed(2));
              c.vz = Number(((-dz / d) * 3.4).toFixed(2));
              this.hostEmitAll(room, {
                type: 'game:snakeHit',
                targetId: nearest.id,
                kx,
                kz,
                damage: 10,
                standings: room.game.standings,
              });
            }
          }
        } else if (Math.random() < 0.09) {
          const turn = (Math.random() - 0.5) * 1.4;
          const curAngle = Math.atan2(c.vx, c.vz) + turn;
          c.vx = Number((Math.sin(curAngle) * 3.5).toFixed(2));
          c.vz = Number((Math.cos(curAngle) * 3.5).toFixed(2));
        }
      } else if (Math.random() < (c.kind === 'cockroach' ? 0.22 : 0.12)) {
        const turn = (Math.random() - 0.5) * (c.kind === 'cockroach' ? 2.4 : 1.7);
        const speed = c.kind === 'mouse' ? 4.6 : 3.9;
        const curAngle = Math.atan2(c.vx, c.vz) + turn;
        c.vx = Number((Math.sin(curAngle) * speed).toFixed(2));
        c.vz = Number((Math.cos(curAngle) * speed).toFixed(2));
      }

      c.x = Number((c.x + c.vx * dt).toFixed(2));
      c.z = Number((c.z + c.vz * dt).toFixed(2));

      if (Math.abs(c.x) > 15.8) {
        c.vx = -Math.sign(c.x) * Math.abs(c.vx || 3.5);
        c.x = Number((Math.sign(c.x) * 15.6).toFixed(2));
      }
      if (Math.abs(c.z) > 13.2) {
        c.vz = -Math.sign(c.z) * Math.abs(c.vz || 3.5);
        c.z = Number((Math.sign(c.z) * 13.0).toFixed(2));
      }
      c.rotY = Number(Math.atan2(c.vx, c.vz).toFixed(2));
    }
  }

  private startHostGameIntervals(room: P2pHostRoom) {
    this.stopHostGameIntervals(room);

    room.critterInterval = setInterval(() => {
      if (this.p2pRoom !== room || room.game.phase !== 'playing') return;
      this.stepHostCritters(room, 0.12);
      this.hostEmitAll(room, { type: 'game:crittersSync', critters: room.game.critters });
    }, 120);
  }

  private hostEmitAll(room: P2pHostRoom, msg: ServerWsMessage, exceptId?: string) {
    for (const [peerId, conn] of room.conns.entries()) {
      if (peerId !== exceptId && conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore transient datachannel send error
        }
      }
    }
    if (exceptId !== this.selfId) {
      this.handleP2pIncomingMessage(msg);
    }
  }

  private hostProcessClientMessage(
    senderId: string,
    msg: ClientWsMessage,
    senderConn?: DataConnection,
  ) {
    const room = this.p2pRoom;
    if (!room) return;

    if (msg.type === 'room:join') {
      const spawnAngle = Math.random() * Math.PI * 2;
      const spawnR = 7.2 + Math.random() * 2.5;
      const prevScore = room.players.get(senderId)?.score ?? 0;
      const player: PlayerState = {
        id: senderId,
        name: msg.name.trim().slice(0, 18) || 'Guest',
        avatar: msg.avatar,
        pos: {
          x: Number((Math.cos(spawnAngle) * spawnR).toFixed(2)),
          y: 0,
          z: Number((Math.sin(spawnAngle) * spawnR).toFixed(2)),
          rotY: Number((spawnAngle + Math.PI).toFixed(2)),
          vx: 0,
          vz: 0,
        },
        emote: 'none',
        emoteUntil: 0,
        speaking: false,
        voiceLevel: 0,
        voiceEffect: msg.voiceEffect || 'natural',
        score: prevScore,
        isOnStage: false,
        swingSeq: 0,
      };
      room.players.set(senderId, player);
      room.game.standings = this.computeHostStandings(room);

      if (senderConn && senderConn.open) {
        senderConn.send({
          type: 'room:joined',
          selfId: senderId,
          roomId: this.currentRoomId,
          players: Array.from(room.players.values()),
          messages: room.messages,
          game: room.game,
        } satisfies ServerWsMessage);
      }

      this.hostEmitAll(room, { type: 'player:joined', player }, senderId);
      const joinSys: ChatMessage = {
        id: nextLocalId('sys'),
        senderId: 'system',
        senderName: 'Forest Plaza',
        accentColor: '#16a34a',
        text: `${player.name} entered room ${this.currentRoomId}.`,
        timestamp: Date.now(),
        isSystem: true,
      };
      room.messages = [...room.messages.slice(-49), joinSys];
      this.hostEmitAll(room, { type: 'chat:message', message: joinSys }, senderId);
      return;
    }

    const player = room.players.get(senderId);
    if (!player) return;

    switch (msg.type) {
      case 'player:move': {
        player.pos = { ...msg.pos };
        player.isOnStage = Boolean(msg.isOnStage);
        this.hostEmitAll(
          room,
          {
            type: 'player:moved',
            playerId: senderId,
            pos: player.pos,
            isOnStage: player.isOnStage,
          },
          senderId,
        );
        break;
      }

      case 'player:update': {
        const patch: Partial<PlayerState> = {};
        if (typeof msg.name === 'string') {
          player.name = msg.name.trim().slice(0, 18) || player.name;
          patch.name = player.name;
        }
        if (msg.avatar) {
          player.avatar = msg.avatar;
          patch.avatar = player.avatar;
        }
        if (msg.voiceEffect) {
          player.voiceEffect = msg.voiceEffect;
          patch.voiceEffect = player.voiceEffect;
        }
        if (typeof msg.speaking === 'boolean') {
          player.speaking = msg.speaking;
          patch.speaking = player.speaking;
        }
        if (typeof msg.voiceLevel === 'number') {
          player.voiceLevel = Math.max(0, Math.min(1, msg.voiceLevel));
          patch.voiceLevel = player.voiceLevel;
        }
        if (msg.emote) {
          player.emote = msg.emote;
          player.emoteUntil = msg.emote === 'none' ? 0 : Date.now() + 2600;
          patch.emote = player.emote;
          patch.emoteUntil = player.emoteUntil;
        }
        this.hostEmitAll(room, { type: 'player:updated', playerId: senderId, patch }, senderId);
        break;
      }

      case 'player:swing': {
        this.hostEmitAll(
          room,
          {
            type: 'player:swung',
            playerId: senderId,
            x: msg.x,
            y: msg.y,
            z: msg.z,
            rotY: msg.rotY,
          },
          senderId,
        );
        break;
      }

      case 'chat:send': {
        const text = String(msg.text || '').trim().slice(0, 240);
        if (!text) return;
        const chatMsg: ChatMessage = {
          id: nextLocalId('msg'),
          senderId,
          senderName: player.name,
          accentColor: player.avatar.outfitColor,
          text,
          timestamp: Date.now(),
        };
        room.messages = [...room.messages.slice(-49), chatMsg];
        this.hostEmitAll(room, { type: 'chat:message', message: chatMsg });
        break;
      }

      case 'soundboard:trigger': {
        this.hostEmitAll(room, {
          type: 'soundboard:trigger',
          playerId: senderId,
          soundId: msg.soundId,
          x: player.pos.x,
          y: player.pos.y,
          z: player.pos.z,
        });
        break;
      }

      case 'game:start': {
        room.game.phase = 'playing';
        if (room.game.critters.length === 0) {
          room.game.critters = createInitialHostCritters();
        }
        this.startHostGameIntervals(room);
        this.hostEmitAll(room, { type: 'game:started', game: room.game });
        break;
      }

      case 'game:hitCritter': {
        if (room.game.phase !== 'playing') return;
        const idx = room.game.critters.findIndex((c) => c.id === msg.critterId);
        if (idx === -1) return;
        const critter = room.game.critters[idx];
        room.game.critters.splice(idx, 1);
        player.score += critter.value;
        room.game.standings = this.computeHostStandings(room);

        this.hostEmitAll(room, {
          type: 'game:critterHit',
          critterId: critter.id,
          kind: critter.kind,
          x: critter.x,
          z: critter.z,
          playerId: senderId,
          points: critter.value,
          standings: room.game.standings,
        });

        setTimeout(() => {
          if (this.p2pRoom === room && room.game.phase === 'playing') {
            room.game.critters.push(createRoomCritter(critter.kind));
            this.hostEmitAll(room, { type: 'game:crittersSync', critters: room.game.critters });
          }
        }, 1300);
        break;
      }

      case 'game:hitPlayer': {
        const target = room.players.get(msg.targetId);
        if (!target || msg.targetId === senderId) return;
        const cdKey = `${senderId}->${msg.targetId}`;
        const now = Date.now();
        if ((room.hitCooldowns.get(cdKey) ?? 0) > now) return;
        room.hitCooldowns.set(cdKey, now + 750);

        const points = 30;
        player.score += points;
        room.game.standings = this.computeHostStandings(room);

        this.hostEmitAll(room, {
          type: 'game:playerHit',
          attackerId: senderId,
          targetId: msg.targetId,
          kx: Number(msg.kx) || 0,
          kz: Number(msg.kz) || 0,
          points,
          standings: room.game.standings,
        });
        break;
      }
    }
  }

  private connectAsP2pGuest(hostPeerId: string, _isMigration: boolean, retryCount: number) {
    if (this.intentionalClose) return;

    let guestPeer: Peer;
    try {
      guestPeer = new Peer(makeGuestPeerId(), PEER_OPTIONS);
    } catch {
      this.activateLocalFallback();
      return;
    }

    this.p2pPeer = guestPeer;
    this.p2pIsHost = false;
    this.installUnloadCleanup();

    let connOpened = false;

    const failTimer = setTimeout(() => {
      if (!connOpened && !this.intentionalClose && this.p2pPeer === guestPeer) {
        this.cleanupP2p();
        if (retryCount < 2) {
          this.startP2pSession(false, retryCount + 1);
        } else {
          this.activateLocalFallback();
        }
      }
    }, 6500);

    guestPeer.on('open', (myId) => {
      if (this.intentionalClose || this.p2pPeer !== guestPeer) return;
      this.selfId = myId;
      this.attachPeerCallListener(guestPeer);

      const conn = guestPeer.connect(hostPeerId, { reliable: true, serialization: 'json' });
      this.p2pHostConn = conn;

      conn.on('open', () => {
        if (this.intentionalClose || this.p2pPeer !== guestPeer) return;
        connOpened = true;
        clearTimeout(failTimer);
        this.onModeChange('live');
        if (this.currentAvatar) {
          conn.send({
            type: 'room:join',
            roomId: this.currentRoomId,
            name: this.currentName,
            avatar: this.currentAvatar,
            voiceEffect: this.currentVoiceEffect,
          } satisfies ClientWsMessage);
        }
      });

      conn.on('data', (raw) => {
        if (this.p2pPeer !== guestPeer) return;
        const msg = raw as ServerWsMessage;
        if (!msg || typeof msg.type !== 'string') return;
        this.handleP2pIncomingMessage(msg);
      });

      conn.on('close', () => {
        if (this.intentionalClose || this.p2pPeer !== guestPeer) return;
        if (connOpened) {
          this.scheduleHostMigration();
        }
      });
    });

    guestPeer.on('error', (err) => {
      if (this.intentionalClose || this.p2pPeer !== guestPeer) return;
      if (!connOpened) {
        clearTimeout(failTimer);
        this.cleanupP2p();
        if (err.type === 'peer-unavailable' && retryCount < 2) {
          this.migrationTimer = setTimeout(() => {
            this.startP2pSession(false, retryCount + 1);
          }, 950);
        } else {
          this.activateLocalFallback();
        }
      }
    });
  }

  private scheduleHostMigration() {
    this.cleanupP2p();
    this.onModeChange('connecting');

    const hostId = toHostPeerId(this.currentRoomId);
    const remainingIds = Array.from(this.snapshotPlayers.keys())
      .filter((id) => id !== hostId)
      .sort();
    const myRank = Math.max(0, remainingIds.indexOf(this.selfId));
    const delayMs = myRank * 850 + 250;

    this.migrationTimer = setTimeout(() => {
      if (!this.intentionalClose) {
        this.startP2pSession(true, 0);
      }
    }, delayMs);
  }

  private handleP2pIncomingMessage(msg: ServerWsMessage) {
    // Keep snapshot synchronized for seamless host migration & track P2P audio calls
    if (msg.type === 'room:joined') {
      this.selfId = msg.selfId;
      this.snapshotPlayers.clear();
      for (const p of msg.players) {
        this.snapshotPlayers.set(p.id, p);
        if (p.id !== this.selfId) {
          this.maybeInitiateP2pCall(p.id, true);
        }
      }
      this.snapshotMessages = msg.messages;
      this.snapshotGame = msg.game;
    } else if (msg.type === 'player:joined') {
      this.snapshotPlayers.set(msg.player.id, msg.player);
      if (msg.player.id !== this.selfId) {
        this.maybeInitiateP2pCall(msg.player.id, true);
      }
    } else if (msg.type === 'player:left') {
      this.snapshotPlayers.delete(msg.playerId);
      this.closeP2pMedia(msg.playerId);
    } else if (msg.type === 'player:moved') {
      const p = this.snapshotPlayers.get(msg.playerId);
      if (p) {
        p.pos = msg.pos;
        p.isOnStage = msg.isOnStage;
      }
    } else if (msg.type === 'chat:message') {
      this.snapshotMessages = [...this.snapshotMessages.slice(-49), msg.message];
    } else if (msg.type === 'game:started') {
      this.snapshotGame = msg.game;
    } else if (msg.type === 'game:tick') {
      this.snapshotGame = { ...this.snapshotGame, timeLeft: msg.timeLeft, standings: msg.standings };
    } else if (msg.type === 'game:crittersSync') {
      this.snapshotGame = { ...this.snapshotGame, critters: msg.critters };
    } else if (msg.type === 'game:ended') {
      this.snapshotGame = {
        ...this.snapshotGame,
        phase: 'ended',
        timeLeft: 0,
        critters: [],
        standings: msg.standings,
      };
    }

    this.onServerMessage(msg);
  }

  private attachPeerCallListener(peer: Peer) {
    peer.on('call', (call) => {
      const outStream = voiceEngine.hasMicActive() ? voiceEngine.getOutgoingStream() : null;
      call.answer(outStream ?? undefined);
      this.bindP2pMediaCall(call);
    });
  }

  private maybeInitiateP2pCall(peerId: string, respectTieBreaker: boolean) {
    if (!this.p2pPeer || this.p2pPeer.destroyed || !voiceEngine.hasMicActive()) return;
    if (respectTieBreaker && this.selfId > peerId) return;

    const stream = voiceEngine.getOutgoingStream();
    if (!stream) return;

    const existing = this.p2pMediaConns.get(peerId);
    const track = stream.getAudioTracks()[0];
    if (existing && existing.open && existing.peerConnection && track) {
      const sender = existing.peerConnection.getSenders().find((s) => s.track?.kind === 'audio');
      if (sender) {
        void sender.replaceTrack(track);
        return;
      }
    }

    const call = this.p2pPeer.call(peerId, stream);
    this.bindP2pMediaCall(call);
  }

  private bindP2pMediaCall(call: MediaConnection) {
    const peerId = call.peer;
    this.p2pMediaConns.set(peerId, call);

    call.on('stream', (remoteStream) => {
      if (remoteStream.getAudioTracks().length > 0) {
        voiceEngine.attachRemoteStream(peerId, remoteStream);
      }
    });

    call.on('close', () => {
      if (this.p2pMediaConns.get(peerId) === call) {
        this.p2pMediaConns.delete(peerId);
        voiceEngine.detachRemoteStream(peerId);
      }
    });
  }

  private closeP2pMedia(peerId: string) {
    const call = this.p2pMediaConns.get(peerId);
    if (call) {
      call.close();
      this.p2pMediaConns.delete(peerId);
    }
    voiceEngine.detachRemoteStream(peerId);
  }

  private installUnloadCleanup() {
    if (this.unloadHandler) return;
    this.unloadHandler = () => {
      this.cleanupP2p();
    };
    window.addEventListener('beforeunload', this.unloadHandler);
  }

  private cleanupP2p() {
    if (this.p2pWatchdog) {
      clearTimeout(this.p2pWatchdog);
      this.p2pWatchdog = null;
    }
    if (this.migrationTimer) {
      clearTimeout(this.migrationTimer);
      this.migrationTimer = null;
    }
    if (this.p2pRoom) {
      this.stopHostGameIntervals(this.p2pRoom);
      for (const conn of this.p2pRoom.conns.values()) {
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
      this.p2pRoom.conns.clear();
      this.p2pRoom = null;
    }
    if (this.p2pHostConn) {
      try {
        this.p2pHostConn.close();
      } catch {
        // ignore
      }
      this.p2pHostConn = null;
    }
    for (const id of Array.from(this.p2pMediaConns.keys())) {
      this.closeP2pMedia(id);
    }
    if (this.p2pPeer) {
      try {
        this.p2pPeer.destroy();
      } catch {
        // ignore
      }
      this.p2pPeer = null;
    }
    this.p2pIsHost = false;
  }

  // ==================== OFFLINE / LOCAL TAB FALLBACK ====================

  private activateLocalFallback() {
    if (this.bc) return;
    this.onModeChange('local-fallback');
    this.selfId = `tab_${Math.random().toString(36).slice(2, 9)}`;
    const roomId = this.currentRoomId;
    const bc = new BroadcastChannel(`echoplaza_room_${roomId}`);
    this.bc = bc;

    const selfPlayer: PlayerState = {
      id: this.selfId,
      name: this.currentName,
      avatar: this.currentAvatar!,
      pos: { x: 0, y: 0, z: 7.5, rotY: Math.PI, vx: 0, vz: 0 },
      emote: 'none',
      emoteUntil: 0,
      speaking: false,
      voiceLevel: 0,
      voiceEffect: this.currentVoiceEffect,
      score: 0,
      isOnStage: false,
    };

    this.handleWsIncomingMessage({
      type: 'room:joined',
      selfId: this.selfId,
      roomId,
      players: [selfPlayer],
      messages: [
        {
          id: 'local_sys',
          senderId: 'system',
          senderName: 'Forest Plaza',
          accentColor: '#14b8a6',
          text: `Connected to Room ${roomId} in local offline mode. Open another tab or reconnect internet for cross-device multiplayer.`,
          timestamp: Date.now(),
          isSystem: true,
        },
      ],
      game: { phase: 'idle', timeLeft: 60, duration: 60, critters: [], standings: [] },
    });

    bc.onmessage = (ev) => {
      const data = ev.data as { fromId: string; msg: ServerWsMessage };
      if (!data || data.fromId === this.selfId) return;
      this.handleWsIncomingMessage(data.msg);
    };

    bc.postMessage({
      fromId: this.selfId,
      msg: { type: 'player:joined', player: selfPlayer } satisfies ServerWsMessage,
    });
  }

  // ==================== PUBLIC SEND & MIC TRACK ====================

  public send(msg: ClientWsMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
      return;
    }

    if (this.p2pPeer && !this.p2pPeer.destroyed) {
      if (this.p2pIsHost) {
        this.hostProcessClientMessage(this.selfId, msg);
        return;
      }
      if (this.p2pHostConn && this.p2pHostConn.open) {
        this.p2pHostConn.send(msg);
        return;
      }
    }

    if (this.bc && this.selfId) {
      if (msg.type === 'player:move') {
        this.bc.postMessage({
          fromId: this.selfId,
          msg: {
            type: 'player:moved',
            playerId: this.selfId,
            pos: msg.pos,
            isOnStage: msg.isOnStage,
          } satisfies ServerWsMessage,
        });
      } else if (msg.type === 'player:swing') {
        this.bc.postMessage({
          fromId: this.selfId,
          msg: {
            type: 'player:swung',
            playerId: this.selfId,
            x: msg.x,
            y: msg.y,
            z: msg.z,
            rotY: msg.rotY,
          } satisfies ServerWsMessage,
        });
      } else if (msg.type === 'chat:send') {
        const chatMsg = {
          id: `loc_${Date.now()}`,
          senderId: this.selfId,
          senderName: this.currentName,
          accentColor: this.currentAvatar?.outfitColor || '#f59e0b',
          text: msg.text,
          timestamp: Date.now(),
        };
        this.handleWsIncomingMessage({ type: 'chat:message', message: chatMsg });
        this.bc.postMessage({
          fromId: this.selfId,
          msg: { type: 'chat:message', message: chatMsg } satisfies ServerWsMessage,
        });
      } else if (msg.type === 'soundboard:trigger') {
        const sbMsg: ServerWsMessage = {
          type: 'soundboard:trigger',
          playerId: this.selfId,
          soundId: msg.soundId,
          x: msg.x,
          y: msg.y,
          z: msg.z,
        };
        this.handleWsIncomingMessage(sbMsg);
        this.bc.postMessage({ fromId: this.selfId, msg: sbMsg });
      }
    }
  }

  public refreshOutgoingMicTrack() {
    const stream = voiceEngine.getOutgoingStream();
    if (!stream) return;
    const track = stream.getAudioTracks()[0];
    if (!track) return;

    // WebSocket-signaled WebRTC peers
    for (const state of this.peerConns.values()) {
      const senders = state.pc.getSenders();
      const audioSender = senders.find((s) => s.track?.kind === 'audio');
      if (audioSender) {
        void audioSender.replaceTrack(track);
      } else {
        state.pc.addTrack(track, stream);
      }
    }

    // Serverless PeerJS audio calls
    if (this.p2pPeer && !this.p2pPeer.destroyed) {
      for (const peerId of this.snapshotPlayers.keys()) {
        if (peerId !== this.selfId) {
          this.maybeInitiateP2pCall(peerId, false);
        }
      }
    }
  }

  // ==================== WEBSOCKET-SIGNALED WEBRTC MESH ====================

  private ensureRtcPeer(peerId: string): PeerConnState {
    const existing = this.peerConns.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const polite = this.selfId < peerId;
    const state: PeerConnState = { pc, makingOffer: false, polite };
    this.peerConns.set(peerId, state);

    const outStream = voiceEngine.getOutgoingStream();
    if (outStream) {
      for (const track of outStream.getAudioTracks()) {
        pc.addTrack(track, outStream);
      }
    }

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.send({
          type: 'rtc:signal',
          toId: peerId,
          signal: { kind: 'ice', candidate: candidate.toJSON() },
        });
      }
    };

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
      voiceEngine.attachRemoteStream(peerId, remoteStream);
    };

    pc.onnegotiationneeded = async () => {
      try {
        state.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          this.send({
            type: 'rtc:signal',
            toId: peerId,
            signal: { kind: 'offer', sdp: pc.localDescription.toJSON() },
          });
        }
      } catch {
        // ignore transient negotiation errors
      } finally {
        state.makingOffer = false;
      }
    };

    return state;
  }

  private async handleRtcSignal(
    fromId: string,
    signal: Extract<ClientWsMessage, { type: 'rtc:signal' }>['signal'],
  ) {
    const state = this.ensureRtcPeer(fromId);
    const pc = state.pc;

    try {
      if (signal.kind === 'offer') {
        const offerCollision = state.makingOffer || pc.signalingState !== 'stable';
        if (offerCollision && !state.polite) return;
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        await pc.setLocalDescription();
        if (pc.localDescription) {
          this.send({
            type: 'rtc:signal',
            toId: fromId,
            signal: { kind: 'answer', sdp: pc.localDescription.toJSON() },
          });
        }
      } else if (signal.kind === 'answer') {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
      } else if (signal.kind === 'ice' && signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch {
      // ignore stale ICE/SDP
    }
  }

  private closeRtcPeer(peerId: string) {
    const state = this.peerConns.get(peerId);
    if (state) {
      state.pc.close();
      this.peerConns.delete(peerId);
    }
    voiceEngine.detachRemoteStream(peerId);
  }

  private cleanupTransport() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.cleanupP2p();
    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }
    for (const id of Array.from(this.peerConns.keys())) {
      this.closeRtcPeer(id);
    }
  }

  public disconnect() {
    this.intentionalClose = true;
    if (this.unloadHandler) {
      window.removeEventListener('beforeunload', this.unloadHandler);
      this.unloadHandler = null;
    }
    this.cleanupTransport();
    this.onModeChange('disconnected');
  }
}
