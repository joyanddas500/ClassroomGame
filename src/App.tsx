import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Menu,
  Radio,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { voiceEngine } from './audio/voiceEngine.ts';
import { ActionControlsOverlay } from './components/ActionControlsOverlay.tsx';
import { AvatarCustomizerDrawer } from './components/AvatarCustomizerDrawer.tsx';
import { ChatDrawer } from './components/ChatDrawer.tsx';
import { PauseMenuModal } from './components/GameModals.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { TitleLobbyOverlay } from './components/TitleLobbyOverlay.tsx';
import { RealtimeRoomClient, type ConnectionMode } from './net/realtimeClient.ts';
import { PlazaViewport } from './three/PlazaViewport.tsx';
import {
  DEFAULT_AVATAR,
  type AvatarConfig,
  type ChatMessage,
  type CritterItem,
  type CritterKind,
  type EmoteType,
  type GameState,
  type PlayerState,
  type PlayerTransform,
  type SoundboardId,
  type VoiceEffectType,
} from './types/room.ts';

function loadSavedAvatar(): AvatarConfig {
  try {
    const raw = localStorage.getItem('echoplaza_avatar_v3');
    if (raw) {
      return { ...DEFAULT_AVATAR, ...JSON.parse(raw) };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_AVATAR;
}

function loadSavedName(): string {
  try {
    const raw = localStorage.getItem('echoplaza_name_v1');
    if (raw && raw.trim()) return raw.trim().slice(0, 18);
  } catch {
    // ignore
  }
  return `Guest-${Math.floor(100 + Math.random() * 900)}`;
}

function getInitialRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('room');
  if (fromUrl && fromUrl.trim()) {
    return fromUrl.trim().toUpperCase().slice(0, 16);
  }
  return '404';
}

function createLocalCritter(kind?: CritterKind): CritterItem {
  const roll = Math.random();
  const k: CritterKind = kind ?? (roll < 0.4 ? 'mouse' : roll < 0.8 ? 'cockroach' : 'snake');
  const x = (Math.random() - 0.5) * 28;
  const z = (Math.random() - 0.5) * 24;
  const speed = k === 'mouse' ? 4.3 : k === 'snake' ? 4.1 : 3.6;
  const ma = Math.random() * Math.PI * 2;
  return {
    id: `loc_crt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: k,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    vx: Number((Math.sin(ma) * speed).toFixed(2)),
    vz: Number((Math.cos(ma) * speed).toFixed(2)),
    rotY: ma,
    value: k === 'snake' ? 50 : k === 'mouse' ? 25 : 15,
  };
}

function createInitialLocalCritters(): CritterItem[] {
  const list: CritterItem[] = [];
  for (let i = 0; i < 5; i += 1) list.push(createLocalCritter('mouse'));
  for (let i = 0; i < 5; i += 1) list.push(createLocalCritter('cockroach'));
  for (let i = 0; i < 3; i += 1) list.push(createLocalCritter('snake'));
  return list;
}

export default function App() {
  const [mode, setMode] = useState<'lobby' | 'playing'>('lobby');
  const [roomId, setRoomId] = useState<string>(getInitialRoomCode);
  const [name, setName] = useState<string>(loadSavedName);
  const [avatar, setAvatar] = useState<AvatarConfig>(loadSavedAvatar);
  const [voiceEffect, setVoiceEffect] = useState<VoiceEffectType>('natural');

  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [connMode, setConnMode] = useState<ConnectionMode>('disconnected');
  const [selfId, setSelfId] = useState('local');
  const [selfOnStage, setSelfOnStage] = useState(false);
  const [selfEmote, setSelfEmote] = useState<EmoteType>('none');

  const [micActive, setMicActive] = useState(false);
  const [micMuted, setMicMuted] = useState(true);
  const [monitorEnabled, setMonitorEnabled] = useState(false);
  const [audioMuted, setAudioMuted] = useState(false);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [micNotice, setMicNotice] = useState<string | null>(null);

  const [remotePlayers, setRemotePlayers] = useState<Map<string, PlayerState>>(() => new Map());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [game, setGame] = useState<GameState>({
    phase: 'playing',
    timeLeft: 0,
    duration: 0,
    critters: [],
    standings: [],
  });

  const [swingTriggerSeq, setSwingTriggerSeq] = useState(0);
  const [jumpTriggerSeq, setJumpTriggerSeq] = useState(0);
  const [remoteSwingEvent, setRemoteSwingEvent] = useState<{
    playerId: string;
    seq: number;
  } | null>(null);
  const [knockbackEvent, setKnockbackEvent] = useState<{
    kx: number;
    kz: number;
    isSnake?: boolean;
    seq: number;
  } | null>(null);
  const [jouniorReaction, setJouniorReaction] = useState<{
    mood: 'good' | 'bad' | 'emote';
    text: string;
    emote: EmoteType;
    seq: number;
  } | null>(null);
  const [lastChatBubble, setLastChatBubble] = useState<{
    senderId: string;
    text: string;
    seq: number;
  } | null>(null);
  const [lastBurstEvent, setLastBurstEvent] = useState<{
    x: number;
    y: number;
    z: number;
    color: string;
    seq: number;
  } | null>(null);

  const seqRef = useRef(1);
  const selfIdRef = useRef(selfId);
  selfIdRef.current = selfId;
  const selfPosRef = useRef<PlayerTransform>({ x: 0, y: 0, z: 5.5, rotY: Math.PI, vx: 0, vz: 0 });
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const emoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localSnakeCooldownRef = useRef(0);
  const joystickRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const cameraDragRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const triggerJounior = useCallback(
    (mood: 'good' | 'bad' | 'emote', text: string, emote: EmoteType) => {
      seqRef.current += 1;
      setJouniorReaction({ mood, text, emote, seq: seqRef.current });
    },
    [],
  );

  useEffect(() => {
    try {
      localStorage.setItem('echoplaza_avatar_v3', JSON.stringify(avatar));
      localStorage.setItem('echoplaza_name_v1', name);
    } catch {
      // ignore
    }
  }, [avatar, name]);

  const clientRef = useRef<RealtimeRoomClient | null>(null);

  useEffect(() => {
    const client = new RealtimeRoomClient(
      (msg) => {
        switch (msg.type) {
          case 'room:joined': {
            setSelfId(msg.selfId);
            setRoomId(msg.roomId);
            const map = new Map<string, PlayerState>();
            for (const p of msg.players) {
              if (p.id !== msg.selfId) map.set(p.id, p);
            }
            setRemotePlayers(map);
            setMessages(msg.messages);
            setGame(msg.game);
            break;
          }
          case 'player:joined': {
            setRemotePlayers((prev) => {
              const next = new Map(prev);
              next.set(msg.player.id, msg.player);
              return next;
            });
            triggerJounior('emote', `Senior, ${msg.player.name} just joined!`, 'wave');
            break;
          }
          case 'player:left': {
            setRemotePlayers((prev) => {
              const next = new Map(prev);
              next.delete(msg.playerId);
              return next;
            });
            break;
          }
          case 'player:moved': {
            setRemotePlayers((prev) => {
              const existing = prev.get(msg.playerId);
              if (!existing) return prev;
              const next = new Map(prev);
              next.set(msg.playerId, {
                ...existing,
                pos: msg.pos,
                isOnStage: msg.isOnStage,
              });
              return next;
            });
            break;
          }
          case 'player:updated': {
            setRemotePlayers((prev) => {
              const existing = prev.get(msg.playerId);
              if (!existing) return prev;
              const next = new Map(prev);
              next.set(msg.playerId, { ...existing, ...msg.patch });
              return next;
            });
            break;
          }
          case 'player:swung': {
            seqRef.current += 1;
            setRemoteSwingEvent({ playerId: msg.playerId, seq: seqRef.current });
            break;
          }
          case 'chat:message': {
            setMessages((prev) => [...prev.slice(-79), msg.message]);
            if (!msg.message.isSystem) {
              seqRef.current += 1;
              setLastChatBubble({
                senderId: msg.message.senderId,
                text: msg.message.text,
                seq: seqRef.current,
              });
              if (!chatOpenRef.current) {
                setUnreadChat((c) => c + 1);
              }
            }
            break;
          }
          case 'soundboard:trigger': {
            voiceEngine.playSpatialSoundboard(msg.soundId, msg.x, msg.y, msg.z);
            seqRef.current += 1;
            setLastBurstEvent({
              x: msg.x,
              y: msg.y + 1.4,
              z: msg.z,
              color: msg.soundId === 'bass' ? '#f59e0b' : '#10b981',
              seq: seqRef.current,
            });
            triggerJounior('emote', 'Ooh Senior! Nice beat!', 'dance');
            break;
          }
          case 'game:started': {
            setGame(msg.game);
            break;
          }
          case 'game:tick': {
            setGame((prev) => ({
              ...prev,
              timeLeft: msg.timeLeft,
              standings: msg.standings,
            }));
            break;
          }
          case 'game:crittersSync': {
            setGame((prev) => ({
              ...prev,
              critters: msg.critters,
            }));
            break;
          }
          case 'game:critterHit': {
            seqRef.current += 1;
            setLastBurstEvent({
              x: msg.x,
              y: 0.4,
              z: msg.z,
              color:
                msg.kind === 'snake'
                  ? '#22c55e'
                  : msg.kind === 'mouse'
                    ? '#f472b6'
                    : '#f59e0b',
              seq: seqRef.current,
            });
            setGame((prev) => ({
              ...prev,
              critters: prev.critters.filter((c) => c.id !== msg.critterId),
              standings: msg.standings,
            }));
            if (msg.playerId === selfIdRef.current) {
              if (msg.kind === 'snake') {
                triggerJounior('good', 'Whoa Senior! Big snake down! +50!', 'cheer');
              } else if (msg.kind === 'mouse') {
                triggerJounior('good', 'Nice whack Senior! +25!', 'dance');
              } else {
                triggerJounior('good', 'Splat! Got the roach Senior! +15!', 'cheer');
              }
            }
            break;
          }
          case 'game:playerHit': {
            if (msg.targetId === selfIdRef.current) {
              seqRef.current += 1;
              setKnockbackEvent({ kx: msg.kx, kz: msg.kz, seq: seqRef.current });
              triggerJounior('bad', 'Ouch Senior! Watch your back!', 'wave');
            } else if (msg.attackerId === selfIdRef.current) {
              triggerJounior('good', 'Boom Senior! Direct hit! +30!', 'dance');
            }
            setGame((prev) => ({
              ...prev,
              standings: msg.standings,
            }));
            break;
          }
          case 'game:snakeHit': {
            if (msg.targetId === selfIdRef.current) {
              seqRef.current += 1;
              setKnockbackEvent({
                kx: msg.kx,
                kz: msg.kz,
                isSnake: true,
                seq: seqRef.current,
              });
              triggerJounior('bad', 'Yikes Senior! Snake bit you! -10!', 'wave');
            }
            setGame((prev) => ({
              ...prev,
              standings: msg.standings,
            }));
            break;
          }
          case 'game:ended': {
            setGame((prev) => ({
              ...prev,
              standings: msg.standings,
            }));
            break;
          }
        }
      },
      (newMode) => setConnMode(newMode),
    );
    clientRef.current = client;
    return () => {
      client.disconnect();
      voiceEngine.dispose();
    };
  }, [triggerJounior]);

  // Always-on critters & attacking big snakes when running in local offline fallback mode
  useEffect(() => {
    if (mode !== 'playing' || connMode !== 'local-fallback') return;

    setGame((prev) => ({
      ...prev,
      phase: 'playing',
      critters: prev.critters.length > 0 ? prev.critters : createInitialLocalCritters(),
      standings:
        prev.standings.length > 0
          ? prev.standings
          : [{ id: selfIdRef.current, name, accentColor: avatar.outfitColor, score: 0 }],
    }));

    const timer = setInterval(() => {
      const playerPos = selfPosRef.current;
      const now = Date.now();
      let bitDamage = false;
      let biteKx = 0;
      let biteKz = 0;

      setGame((prev) => {
        const currentCritters =
          prev.critters.length > 0 ? prev.critters : createInitialLocalCritters();
        const moved = currentCritters.map((c) => {
          let vx = c.vx;
          let vz = c.vz;

          if (c.kind === 'snake') {
            const dx = playerPos.x - c.x;
            const dz = playerPos.z - c.z;
            const d = Math.hypot(dx, dz);
            const pSpeed = Math.hypot(playerPos.vx, playerPos.vz);
            if (playerPos.y < 0.5 && pSpeed >= 0.45 && d < 13) {
              const safeD = Math.max(0.001, d);
              vx = (dx / safeD) * 4.1;
              vz = (dz / safeD) * 4.1;
              if (d < 1.25 && now - localSnakeCooldownRef.current >= 2100) {
                localSnakeCooldownRef.current = now;
                bitDamage = true;
                biteKx = Number(((dx / safeD) * 9.5).toFixed(2));
                biteKz = Number(((dz / safeD) * 9.5).toFixed(2));
                vx = (-dx / safeD) * 3.4;
                vz = (-dz / safeD) * 3.4;
              }
            } else if (Math.random() < 0.09) {
              const turn = (Math.random() - 0.5) * 1.4;
              const ang = Math.atan2(vx, vz) + turn;
              vx = Math.sin(ang) * 3.5;
              vz = Math.cos(ang) * 3.5;
            }
          } else if (Math.random() < (c.kind === 'cockroach' ? 0.22 : 0.12)) {
            const turn = (Math.random() - 0.5) * (c.kind === 'cockroach' ? 2.4 : 1.7);
            const spd = c.kind === 'mouse' ? 4.3 : 3.6;
            const ang = Math.atan2(vx, vz) + turn;
            vx = Math.sin(ang) * spd;
            vz = Math.cos(ang) * spd;
          }

          let nx = c.x + vx * 0.12;
          let nz = c.z + vz * 0.12;
          if (Math.abs(nx) > 15.8) {
            vx = -Math.sign(nx) * Math.abs(vx || 3.5);
            nx = Math.sign(nx) * 15.6;
          }
          if (Math.abs(nz) > 13.2) {
            vz = -Math.sign(nz) * Math.abs(vz || 3.5);
            nz = Math.sign(nz) * 13.0;
          }
          return {
            ...c,
            x: Number(nx.toFixed(2)),
            z: Number(nz.toFixed(2)),
            vx: Number(vx.toFixed(2)),
            vz: Number(vz.toFixed(2)),
            rotY: Number(Math.atan2(vx, vz).toFixed(2)),
          };
        });

        let standings = prev.standings;
        if (bitDamage) {
          const curScore = prev.standings[0]?.score ?? 0;
          standings = [
            {
              id: selfIdRef.current,
              name,
              accentColor: avatar.outfitColor,
              score: Math.max(0, curScore - 10),
            },
          ];
        }

        return { ...prev, phase: 'playing', critters: moved, standings };
      });

      if (bitDamage) {
        seqRef.current += 1;
        setKnockbackEvent({
          kx: biteKx,
          kz: biteKz,
          isSnake: true,
          seq: seqRef.current,
        });
        triggerJounior('bad', 'Yikes Senior! Snake bit you! -10!', 'wave');
      }
    }, 120);

    return () => clearInterval(timer);
  }, [mode, connMode, name, avatar.outfitColor, triggerJounior]);

  const enterRoom = useCallback(() => {
    voiceEngine.ensureContext();
    const cleanedRoom =
      roomId
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 16) || '404';
    const cleanedName = name.trim().slice(0, 18) || 'Guest';
    setRoomId(cleanedRoom);
    setName(cleanedName);
    setCustomizerOpen(false);
    setSettingsOpen(false);
    setPauseOpen(false);
    setMode('playing');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.focus();

    const url = new URL(window.location.href);
    url.searchParams.set('room', cleanedRoom);
    window.history.replaceState({}, '', url.toString());

    clientRef.current?.connectAndJoin(cleanedRoom, cleanedName, avatar, voiceEffect);
  }, [roomId, name, avatar, voiceEffect]);

  const leaveRoom = useCallback(() => {
    clientRef.current?.disconnect();
    setRemotePlayers(new Map());
    setMessages([]);
    setPauseOpen(false);
    setSettingsOpen(false);
    setChatOpen(false);
    setGame({ phase: 'playing', timeLeft: 0, duration: 0, critters: [], standings: [] });
    setMode('lobby');
  }, []);

  const handleAvatarChange = useCallback(
    (nextAvatar: AvatarConfig) => {
      setAvatar(nextAvatar);
      if (mode === 'playing') {
        clientRef.current?.send({ type: 'player:update', avatar: nextAvatar });
      }
    },
    [mode],
  );

  const handleNameChange = useCallback(
    (nextName: string) => {
      setName(nextName);
      if (mode === 'playing' && nextName.trim()) {
        clientRef.current?.send({ type: 'player:update', name: nextName.trim() });
      }
    },
    [mode],
  );

  const handleToggleMic = useCallback(async () => {
    voiceEngine.ensureContext();
    if (!micActive) {
      const res = await voiceEngine.enableMic();
      if (!res.ok) {
        setMicNotice(res.error || 'Microphone unavailable');
        setTimeout(() => setMicNotice(null), 4000);
        return;
      }
      setMicActive(true);
      setMicMuted(false);
      clientRef.current?.refreshOutgoingMicTrack();
    } else {
      const nextMuted = !micMuted;
      voiceEngine.setMicMuted(nextMuted);
      setMicMuted(nextMuted);
    }
  }, [micActive, micMuted]);

  const handleToggleMonitor = useCallback(() => {
    voiceEngine.ensureContext();
    const next = !monitorEnabled;
    voiceEngine.setMonitorEnabled(next);
    setMonitorEnabled(next);
  }, [monitorEnabled]);

  const handleToggleAudioMuted = useCallback(() => {
    voiceEngine.ensureContext();
    const next = !audioMuted;
    voiceEngine.setAudioMuted(next);
    setAudioMuted(next);
  }, [audioMuted]);

  const handleToggleMusic = useCallback(() => {
    voiceEngine.ensureContext();
    const next = !musicEnabled;
    voiceEngine.setMusicEnabled(next);
    setMusicEnabled(next);
  }, [musicEnabled]);

  const handleVoiceEffectChange = useCallback(
    (fx: VoiceEffectType) => {
      voiceEngine.ensureContext();
      voiceEngine.setVoiceEffect(fx);
      setVoiceEffect(fx);
      if (mode === 'playing') {
        clientRef.current?.send({ type: 'player:update', voiceEffect: fx });
      }
    },
    [mode],
  );

  const handleTriggerEmote = useCallback(
    (em: EmoteType) => {
      if (emoteTimerRef.current) clearTimeout(emoteTimerRef.current);
      setSelfEmote(em);
      clientRef.current?.send({ type: 'player:update', emote: em });
      triggerJounior(
        'emote',
        em === 'dance' ? "Let's dance Senior!" : em === 'cheer' ? 'Woohoo! Go Senior!' : 'Hey Senior!',
        em,
      );
      emoteTimerRef.current = setTimeout(() => {
        setSelfEmote('none');
      }, 2600);
    },
    [triggerJounior],
  );

  const handleTriggerSoundboard = useCallback((soundId: SoundboardId) => {
    voiceEngine.ensureContext();
    const pos = selfPosRef.current;
    clientRef.current?.send({
      type: 'soundboard:trigger',
      soundId,
      x: pos.x,
      y: pos.y,
      z: pos.z,
    });
  }, []);

  const handleSelfMove = useCallback((pos: PlayerTransform, onStage: boolean) => {
    selfPosRef.current = pos;
    setSelfOnStage((prev) => (prev !== onStage ? onStage : prev));
    clientRef.current?.send({ type: 'player:move', pos, isOnStage: onStage });
  }, []);

  const handleSelfVoiceUpdate = useCallback((speaking: boolean, level: number) => {
    clientRef.current?.send({
      type: 'player:update',
      speaking,
      voiceLevel: Number(level.toFixed(2)),
    });
  }, []);

  const handleSwingBat = useCallback((x: number, y: number, z: number, rotY: number) => {
    clientRef.current?.send({ type: 'player:swing', x, y, z, rotY });
  }, []);

  const handleHitCritter = useCallback(
    (critter: CritterItem) => {
      if (connMode === 'live') {
        clientRef.current?.send({ type: 'game:hitCritter', critterId: critter.id });
        return;
      }

      seqRef.current += 1;
      setLastBurstEvent({
        x: critter.x,
        y: 0.4,
        z: critter.z,
        color:
          critter.kind === 'snake'
            ? '#22c55e'
            : critter.kind === 'mouse'
              ? '#f472b6'
              : '#f59e0b',
        seq: seqRef.current,
      });

      if (critter.kind === 'snake') {
        triggerJounior('good', 'Whoa Senior! Big snake down! +50!', 'cheer');
      } else if (critter.kind === 'mouse') {
        triggerJounior('good', 'Nice whack Senior! +25!', 'dance');
      } else {
        triggerJounior('good', 'Splat! Got the roach Senior! +15!', 'cheer');
      }

      setGame((prev) => {
        const currentScore = (prev.standings[0]?.score || 0) + critter.value;
        const remaining = prev.critters.filter((c) => c.id !== critter.id);
        return {
          ...prev,
          phase: 'playing',
          critters: [...remaining, createLocalCritter(critter.kind)],
          standings: [{ id: selfId, name, accentColor: avatar.outfitColor, score: currentScore }],
        };
      });
    },
    [connMode, selfId, name, avatar.outfitColor, triggerJounior],
  );

  const handleHitPlayer = useCallback((targetId: string, kx: number, kz: number) => {
    clientRef.current?.send({ type: 'game:hitPlayer', targetId, kx, kz });
  }, []);

  const copyRoomLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomId);
    void navigator.clipboard?.writeText(url.toString());
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const totalPlayers = 1 + remotePlayers.size;
  const selfScore = useMemo(
    () => game.standings.find((s) => s.id === selfId)?.score ?? 0,
    [game.standings, selfId],
  );

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#1e242c]">
      <PlazaViewport
        mode={mode}
        customizing={customizerOpen}
        selfId={selfId}
        selfName={name}
        selfAvatar={avatar}
        selfEmote={selfEmote}
        remotePlayers={remotePlayers}
        critters={game.critters}
        joystickRef={joystickRef}
        cameraDragRef={cameraDragRef}
        jumpTriggerSeq={jumpTriggerSeq}
        swingTriggerSeq={swingTriggerSeq}
        remoteSwingEvent={remoteSwingEvent}
        knockbackEvent={knockbackEvent}
        jouniorReaction={jouniorReaction}
        lastChatBubble={lastChatBubble}
        lastBurstEvent={lastBurstEvent}
        onSelfMove={handleSelfMove}
        onSelfVoiceUpdate={handleSelfVoiceUpdate}
        onSwingBat={handleSwingBat}
        onHitCritter={handleHitCritter}
        onHitPlayer={handleHitPlayer}
        onTogglePause={() => setPauseOpen((p) => !p)}
      />

      {mode === 'lobby' && (
        <TitleLobbyOverlay
          roomId={roomId}
          name={name}
          avatar={avatar}
          customizing={customizerOpen}
          onChangeRoomId={setRoomId}
          onChangeName={handleNameChange}
          onChangeAvatar={handleAvatarChange}
          onToggleCustomizing={setCustomizerOpen}
          onEnterRoom={enterRoom}
        />
      )}

      {mode === 'playing' && (
        <>
          <div className="pointer-events-none fixed top-4 left-4 right-4 z-20 flex items-start justify-between gap-4">
            <div className="pointer-events-auto flex items-center gap-3 px-3.5 py-2 rounded-xl bg-[#111622]/94 border border-slate-700/70 shadow-lg">
              <button
                type="button"
                onClick={() => setPauseOpen(true)}
                className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
                title="Room Menu (Esc)"
                aria-label="Open Room Menu"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={copyRoomLink}
                  className="font-mono-num font-semibold text-amber-300 hover:text-amber-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Copy invite link"
                >
                  <span>Room #{roomId}</span>
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-num text-slate-200 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{totalPlayers}</span>
                </span>
                {selfOnStage && (
                  <>
                    <span className="text-slate-600" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-amber-400 font-medium flex items-center gap-1">
                      <Radio className="w-3.5 h-3.5" />
                      <span>Stage Broadcast</span>
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-2">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#111622]/95 border border-slate-700/70 shadow-lg text-xs">
                <span className="text-slate-400">Score</span>
                <span className="font-mono-num font-bold text-emerald-300">{selfScore}</span>
              </div>

              <button
                type="button"
                onClick={() => setSettingsOpen((o) => !o)}
                className={`px-4 py-2 rounded-xl font-display font-bold text-xs flex items-center gap-2 shadow-lg transition-colors whitespace-nowrap cursor-pointer ${
                  settingsOpen
                    ? 'bg-slate-800 text-amber-300 border border-amber-500/50'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Settings</span>
                {unreadChat > 0 && !chatOpen && (
                  <span className="font-mono-num px-1.5 rounded bg-slate-950 text-amber-300 text-[10px] font-bold">
                    {unreadChat}
                  </span>
                )}
              </button>
            </div>
          </div>

          {micNotice && (
            <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-rose-950/95 border border-rose-500/50 text-xs text-rose-100">
              {micNotice}
            </div>
          )}

          {customizerOpen && (
            <div className="pointer-events-none fixed top-16 left-4 z-20">
              <AvatarCustomizerDrawer
                avatar={avatar}
                name={name}
                onChangeName={handleNameChange}
                onChangeAvatar={handleAvatarChange}
                onClose={() => setCustomizerOpen(false)}
              />
            </div>
          )}

          {chatOpen && (
            <ChatDrawer
              messages={messages}
              selfId={selfId}
              onSendMessage={(text) => clientRef.current?.send({ type: 'chat:send', text })}
              onClose={() => setChatOpen(false)}
            />
          )}

          {settingsOpen && (
            <SettingsDrawer
              micActive={micActive}
              micMuted={micMuted}
              monitorEnabled={monitorEnabled}
              audioMuted={audioMuted}
              musicEnabled={musicEnabled}
              voiceEffect={voiceEffect}
              unreadChat={unreadChat}
              chatOpen={chatOpen}
              customizerOpen={customizerOpen}
              onSwingBat={() => setSwingTriggerSeq((s) => s + 1)}
              onToggleMic={() => void handleToggleMic()}
              onToggleMonitor={handleToggleMonitor}
              onToggleAudioMuted={handleToggleAudioMuted}
              onToggleMusic={handleToggleMusic}
              onChangeVoiceEffect={handleVoiceEffectChange}
              onTriggerEmote={handleTriggerEmote}
              onTriggerSoundboard={handleTriggerSoundboard}
              onToggleChat={() => {
                setChatOpen((o) => {
                  if (!o) setUnreadChat(0);
                  return !o;
                });
              }}
              onToggleCustomizer={() => setCustomizerOpen((o) => !o)}
              onClose={() => setSettingsOpen(false)}
            />
          )}

          {!customizerOpen && !pauseOpen && (
            <ActionControlsOverlay
              joystickRef={joystickRef}
              cameraDragRef={cameraDragRef}
              onAttack={() => setSwingTriggerSeq((s) => s + 1)}
              onJump={() => setJumpTriggerSeq((j) => j + 1)}
            />
          )}

          {pauseOpen && (
            <PauseMenuModal
              roomId={roomId}
              onResume={() => setPauseOpen(false)}
              onLeaveRoom={leaveRoom}
              onOpenCustomizer={() => setCustomizerOpen(true)}
            />
          )}
        </>
      )}
    </main>
  );
}
