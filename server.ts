import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  DEFAULT_AVATAR,
  type AvatarConfig,
  type ChatMessage,
  type ClientWsMessage,
  type CritterItem,
  type CritterKind,
  type GameStanding,
  type GameState,
  type PlayerState,
  type ServerWsMessage,
} from './src/types/room.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomId: string | null;
}

interface RoomInstance {
  id: string;
  players: Map<string, PlayerState>;
  clients: Map<string, WebSocket>;
  messages: ChatMessage[];
  game: GameState;
  gameInterval: ReturnType<typeof setInterval> | null;
  critterInterval: ReturnType<typeof setInterval> | null;
  hitCooldowns: Map<string, number>;
  snakeCooldowns: Map<string, number>;
}

const rooms = new Map<string, RoomInstance>();
let idCounter = 1;

function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

function normalizeRoomId(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 16);
  return cleaned || '404';
}

function sanitizeName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  return cleaned || `Guest-${Math.floor(100 + Math.random() * 900)}`;
}

function sanitizeAvatar(raw: AvatarConfig | undefined): AvatarConfig {
  const genders = ['boy', 'girl'] as const;
  const hairs = [
    'headphones',
    'layered',
    'spiky',
    'twintails',
    'bob',
    'sweep',
    'cat_hood',
    'bandana',
    'straw_hat',
    'wizard',
  ] as const;
  const bats = ['hell_slugger', 'classic_wood', 'bamboo', 'golden_slugger', 'host_mic'] as const;
  const safeHex = (v: unknown, fallback: string) =>
    typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;

  return {
    gender: genders.includes(raw?.gender as (typeof genders)[number])
      ? raw!.gender
      : DEFAULT_AVATAR.gender,
    hair: hairs.includes(raw?.hair as (typeof hairs)[number]) ? raw!.hair : DEFAULT_AVATAR.hair,
    bat: bats.includes(raw?.bat as (typeof bats)[number]) ? raw!.bat : DEFAULT_AVATAR.bat,
    skinColor: safeHex(raw?.skinColor, DEFAULT_AVATAR.skinColor),
    hairColor: safeHex(raw?.hairColor, DEFAULT_AVATAR.hairColor),
    outfitColor: safeHex(raw?.outfitColor, DEFAULT_AVATAR.outfitColor),
    eyeColor: safeHex(raw?.eyeColor, DEFAULT_AVATAR.eyeColor),
  };
}

function createCritter(forceKind?: CritterKind): CritterItem {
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
    id: nextId('crt'),
    kind,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    vx: Number(vx.toFixed(2)),
    vz: Number(vz.toFixed(2)),
    rotY: Number(Math.atan2(vx, vz).toFixed(2)),
    value: kind === 'snake' ? 50 : kind === 'mouse' ? 25 : 15,
  };
}

function createInitialCritters(): CritterItem[] {
  const list: CritterItem[] = [];
  for (let i = 0; i < 5; i += 1) list.push(createCritter('mouse'));
  for (let i = 0; i < 5; i += 1) list.push(createCritter('cockroach'));
  for (let i = 0; i < 3; i += 1) list.push(createCritter('snake'));
  return list;
}

function getStandings(room: RoomInstance): GameStanding[] {
  return Array.from(room.players.values())
    .map((p) => ({
      id: p.id,
      name: p.name,
      accentColor: p.avatar.outfitColor,
      score: p.score,
    }))
    .sort((a, b) => b.score - a.score);
}

function getOrCreateRoom(roomId: string): RoomInstance {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      players: new Map(),
      clients: new Map(),
      messages: [
        {
          id: nextId('sys'),
          senderId: 'system',
          senderName: 'SENIOR Room',
          accentColor: '#16a34a',
          text: `Welcome to Room ${roomId}. Swing your bat (Click or F) to bash mice (+25), cockroaches (+15), big snakes (+50), or duel friends (+30)! Watch out—snakes bite (-10)!`,
          timestamp: Date.now(),
          isSystem: true,
        },
      ],
      game: {
        phase: 'playing',
        timeLeft: 0,
        duration: 0,
        critters: createInitialCritters(),
        standings: [],
      },
      gameInterval: null,
      critterInterval: null,
      hitCooldowns: new Map(),
      snakeCooldowns: new Map(),
    };
    rooms.set(roomId, room);
    ensureCritterLoop(room);
  }
  return room;
}

function send(ws: WebSocket, msg: ServerWsMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: RoomInstance, msg: ServerWsMessage, exceptId?: string) {
  const payload = JSON.stringify(msg);
  for (const [clientId, ws] of room.clients.entries()) {
    if (clientId !== exceptId && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function stopRoomGameTimers(room: RoomInstance) {
  if (room.gameInterval) {
    clearInterval(room.gameInterval);
    room.gameInterval = null;
  }
  if (room.critterInterval) {
    clearInterval(room.critterInterval);
    room.critterInterval = null;
  }
}

function stepCritters(room: RoomInstance, dt: number) {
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
            room.game.standings = getStandings(room);
            const kx = Number(((dx / d) * 9.5).toFixed(2));
            const kz = Number(((dz / d) * 9.5).toFixed(2));
            c.vx = Number(((-dx / d) * 3.4).toFixed(2));
            c.vz = Number(((-dz / d) * 3.4).toFixed(2));
            broadcast(room, {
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

function ensureCritterLoop(room: RoomInstance) {
  if (room.critterInterval) return;
  room.critterInterval = setInterval(() => {
    if (room.game.phase !== 'playing') return;
    stepCritters(room, 0.12);
    broadcast(room, { type: 'game:crittersSync', critters: room.game.critters });
  }, 120);
}

function removeClientFromRoom(client: ConnectedClient) {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  if (!room) {
    client.roomId = null;
    return;
  }
  const removedPlayer = room.players.get(client.id);
  room.players.delete(client.id);
  room.clients.delete(client.id);
  room.snakeCooldowns.delete(client.id);
  broadcast(room, { type: 'player:left', playerId: client.id });

  if (removedPlayer) {
    const sysMsg: ChatMessage = {
      id: nextId('sys'),
      senderId: 'system',
      senderName: 'Forest Plaza',
      accentColor: '#64748b',
      text: `${removedPlayer.name} left the clearing.`,
      timestamp: Date.now(),
      isSystem: true,
    };
    room.messages = [...room.messages.slice(-49), sysMsg];
    broadcast(room, { type: 'chat:message', message: sysMsg });
  }

  if (room.clients.size === 0) {
    stopRoomGameTimers(room);
    rooms.delete(room.id);
  }
  client.roomId = null;
}

async function bootstrap() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms/active', (_req, res) => {
    const active = Array.from(rooms.values())
      .map((r) => ({
        roomId: r.id,
        players: r.players.size,
        gamePhase: r.game.phase,
      }))
      .sort((a, b) => b.players - a.players)
      .slice(0, 8);
    res.json({ rooms: active });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const client: ConnectedClient = {
      id: nextId('usr'),
      ws,
      roomId: null,
    };

    ws.on('message', (rawBuffer) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(rawBuffer.toString()) as ClientWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'room:join') {
        if (client.roomId) {
          removeClientFromRoom(client);
        }
        const roomId = normalizeRoomId(msg.roomId);
        const room = getOrCreateRoom(roomId);
        client.roomId = roomId;

        const spawnAngle = Math.random() * Math.PI * 2;
        const spawnR = 7.2 + Math.random() * 2.5;
        const player: PlayerState = {
          id: client.id,
          name: sanitizeName(msg.name),
          avatar: sanitizeAvatar(msg.avatar),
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
          score: 0,
          isOnStage: false,
          swingSeq: 0,
        };

        room.players.set(client.id, player);
        room.clients.set(client.id, ws);
        room.game.standings = getStandings(room);

        send(ws, {
          type: 'room:joined',
          selfId: client.id,
          roomId,
          players: Array.from(room.players.values()),
          messages: room.messages,
          game: room.game,
        });

        broadcast(room, { type: 'player:joined', player }, client.id);

        const joinSys: ChatMessage = {
          id: nextId('sys'),
          senderId: 'system',
          senderName: 'Forest Plaza',
          accentColor: '#16a34a',
          text: `${player.name} entered room ${roomId}.`,
          timestamp: Date.now(),
          isSystem: true,
        };
        room.messages = [...room.messages.slice(-49), joinSys];
        broadcast(room, { type: 'chat:message', message: joinSys }, client.id);
        return;
      }

      if (!client.roomId) return;
      const room = rooms.get(client.roomId);
      if (!room) return;
      const player = room.players.get(client.id);
      if (!player) return;

      switch (msg.type) {
        case 'player:move': {
          player.pos = {
            x: Number(msg.pos.x) || 0,
            y: Number(msg.pos.y) || 0,
            z: Number(msg.pos.z) || 0,
            rotY: Number(msg.pos.rotY) || 0,
            vx: Number(msg.pos.vx) || 0,
            vz: Number(msg.pos.vz) || 0,
          };
          player.isOnStage = Boolean(msg.isOnStage);
          broadcast(
            room,
            {
              type: 'player:moved',
              playerId: client.id,
              pos: player.pos,
              isOnStage: player.isOnStage,
            },
            client.id,
          );
          break;
        }

        case 'player:update': {
          const patch: Partial<PlayerState> = {};
          if (typeof msg.name === 'string') {
            player.name = sanitizeName(msg.name);
            patch.name = player.name;
          }
          if (msg.avatar) {
            player.avatar = sanitizeAvatar(msg.avatar);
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
          broadcast(room, { type: 'player:updated', playerId: client.id, patch }, client.id);
          break;
        }

        case 'player:swing': {
          broadcast(
            room,
            {
              type: 'player:swung',
              playerId: client.id,
              x: Number(msg.x) || player.pos.x,
              y: Number(msg.y) || player.pos.y,
              z: Number(msg.z) || player.pos.z,
              rotY: Number(msg.rotY) || player.pos.rotY,
            },
            client.id,
          );
          break;
        }

        case 'chat:send': {
          const text = String(msg.text || '').trim().slice(0, 240);
          if (!text) return;
          const chatMsg: ChatMessage = {
            id: nextId('msg'),
            senderId: client.id,
            senderName: player.name,
            accentColor: player.avatar.outfitColor,
            text,
            timestamp: Date.now(),
          };
          room.messages = [...room.messages.slice(-49), chatMsg];
          broadcast(room, { type: 'chat:message', message: chatMsg });
          break;
        }

        case 'soundboard:trigger': {
          broadcast(room, {
            type: 'soundboard:trigger',
            playerId: client.id,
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
            room.game.critters = createInitialCritters();
          }
          ensureCritterLoop(room);
          broadcast(room, { type: 'game:started', game: room.game });
          break;
        }

        case 'game:hitCritter': {
          if (room.game.phase !== 'playing') return;
          const idx = room.game.critters.findIndex((c) => c.id === msg.critterId);
          if (idx === -1) return;
          const critter = room.game.critters[idx];
          room.game.critters.splice(idx, 1);
          player.score += critter.value;
          room.game.standings = getStandings(room);

          broadcast(room, {
            type: 'game:critterHit',
            critterId: critter.id,
            kind: critter.kind,
            x: critter.x,
            z: critter.z,
            playerId: client.id,
            points: critter.value,
            standings: room.game.standings,
          });

          setTimeout(() => {
            if (room.game.phase === 'playing') {
              room.game.critters.push(createCritter(critter.kind));
              broadcast(room, { type: 'game:crittersSync', critters: room.game.critters });
            }
          }, 1300);
          break;
        }

        case 'game:hitPlayer': {
          const target = room.players.get(msg.targetId);
          if (!target || msg.targetId === client.id) return;
          const cdKey = `${client.id}->${msg.targetId}`;
          const now = Date.now();
          if ((room.hitCooldowns.get(cdKey) ?? 0) > now) return;
          room.hitCooldowns.set(cdKey, now + 750);

          const points = 30;
          player.score += points;
          room.game.standings = getStandings(room);

          broadcast(room, {
            type: 'game:playerHit',
            attackerId: client.id,
            targetId: msg.targetId,
            kx: Number(msg.kx) || 0,
            kz: Number(msg.kz) || 0,
            points,
            standings: room.game.standings,
          });
          break;
        }

        case 'rtc:signal': {
          const targetWs = room.clients.get(msg.toId);
          if (targetWs && targetWs.readyState === WebSocket.OPEN) {
            send(targetWs, {
              type: 'rtc:signal',
              fromId: client.id,
              signal: msg.signal,
            });
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(client);
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EchoPlaza server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start EchoPlaza server:', err);
  process.exit(1);
});
