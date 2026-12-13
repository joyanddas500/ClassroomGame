export type AvatarGender = 'girl' | 'boy';
export type AvatarHair =
  | 'headphones'
  | 'layered'
  | 'spiky'
  | 'twintails'
  | 'bob'
  | 'sweep'
  | 'cat_hood'
  | 'bandana'
  | 'straw_hat'
  | 'wizard';
export type BatStyle = 'hell_slugger' | 'classic_wood' | 'bamboo' | 'golden_slugger' | 'host_mic';
export type VoiceEffectType = 'natural' | 'robot' | 'helium' | 'deep' | 'radio' | 'cathedral';
export type EmoteType = 'none' | 'wave' | 'dance' | 'cheer';
export type SoundboardId = 'chime' | 'bass' | 'clap';
export type CritterKind = 'mouse' | 'cockroach' | 'snake';

export interface AvatarConfig {
  gender: AvatarGender;
  hair: AvatarHair;
  bat: BatStyle;
  skinColor: string;
  hairColor: string;
  outfitColor: string;
  eyeColor: string;
}

export interface CartoonPreset {
  id: string;
  label: string;
  tagline: string;
  avatar: AvatarConfig;
}

export const CARTOON_PRESETS: CartoonPreset[] = [
  {
    id: 'chibi_girl_hoodie',
    label: 'Hana',
    tagline: 'Chibi Girl · Headphones',
    avatar: {
      gender: 'girl',
      hair: 'headphones',
      bat: 'hell_slugger',
      skinColor: '#fde2d2',
      hairColor: '#7a5443',
      outfitColor: '#f4979c',
      eyeColor: '#5c3322',
    },
  },
  {
    id: 'chibi_boy_hoodie',
    label: 'Riku',
    tagline: 'Chibi Boy · Hoodie',
    avatar: {
      gender: 'boy',
      hair: 'layered',
      bat: 'hell_slugger',
      skinColor: '#fce0ce',
      hairColor: '#744e3c',
      outfitColor: '#4f95f0',
      eyeColor: '#5c3322',
    },
  },
  {
    id: 'sakura_twin',
    label: 'Mina',
    tagline: 'Anime Girl · Twin-Tails',
    avatar: {
      gender: 'girl',
      hair: 'twintails',
      bat: 'hell_slugger',
      skinColor: '#fde2d2',
      hairColor: '#f472b6',
      outfitColor: '#be123c',
      eyeColor: '#ec4899',
    },
  },
  {
    id: 'straw_pirate',
    label: 'Kai',
    tagline: 'Cartoon · Straw Hat',
    avatar: {
      gender: 'boy',
      hair: 'straw_hat',
      bat: 'hell_slugger',
      skinColor: '#efc4a4',
      hairColor: '#1e293b',
      outfitColor: '#dc2626',
      eyeColor: '#0f172a',
    },
  },
  {
    id: 'cat_scout',
    label: 'Neko',
    tagline: 'Anime Girl · Cat Hood',
    avatar: {
      gender: 'girl',
      hair: 'cat_hood',
      bat: 'golden_slugger',
      skinColor: '#fde2d2',
      hairColor: '#fbbf24',
      outfitColor: '#0284c7',
      eyeColor: '#10b981',
    },
  },
  {
    id: 'shinobi_band',
    label: 'Ren',
    tagline: 'Anime Boy · Bandana',
    avatar: {
      gender: 'boy',
      hair: 'bandana',
      bat: 'bamboo',
      skinColor: '#e5b899',
      hairColor: '#0f172a',
      outfitColor: '#1e293b',
      eyeColor: '#ef4444',
    },
  },
  {
    id: 'forest_mage',
    label: 'Yuna',
    tagline: 'Anime Girl · Wizard',
    avatar: {
      gender: 'girl',
      hair: 'wizard',
      bat: 'classic_wood',
      skinColor: '#f3cfb6',
      hairColor: '#e2e8f0',
      outfitColor: '#15803d',
      eyeColor: '#f59e0b',
    },
  },
  {
    id: 'golden_ace',
    label: 'Sora',
    tagline: 'Anime Boy · Spiky',
    avatar: {
      gender: 'boy',
      hair: 'spiky',
      bat: 'golden_slugger',
      skinColor: '#f4d1b8',
      hairColor: '#f59e0b',
      outfitColor: '#1d4ed8',
      eyeColor: '#38bdf8',
    },
  },
];

// Default character is always the Chibi Girl with headphones & pink hoodie
export const DEFAULT_AVATAR: AvatarConfig = CARTOON_PRESETS[0].avatar;

export const JOUNIOR_AVATAR: AvatarConfig = {
  gender: 'boy',
  hair: 'layered',
  bat: 'host_mic',
  skinColor: '#fce0ce',
  hairColor: '#744e3c',
  outfitColor: '#4f95f0',
  eyeColor: '#5c3322',
};

export interface PlayerTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
}

export interface PlayerState {
  id: string;
  name: string;
  avatar: AvatarConfig;
  pos: PlayerTransform;
  emote: EmoteType;
  emoteUntil: number;
  speaking: boolean;
  voiceLevel: number;
  voiceEffect: VoiceEffectType;
  score: number;
  isOnStage: boolean;
  swingSeq?: number;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  accentColor: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface CritterItem {
  id: string;
  kind: CritterKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  rotY: number;
  value: number;
}

export interface GameStanding {
  id: string;
  name: string;
  accentColor: string;
  score: number;
}

export interface GameState {
  phase: 'idle' | 'playing' | 'ended';
  timeLeft: number;
  duration: number;
  critters: CritterItem[];
  standings: GameStanding[];
  startedBy?: string;
}

export type ClientWsMessage =
  | {
      type: 'room:join';
      roomId: string;
      name: string;
      avatar: AvatarConfig;
      voiceEffect: VoiceEffectType;
    }
  | {
      type: 'player:move';
      pos: PlayerTransform;
      isOnStage: boolean;
    }
  | {
      type: 'player:update';
      name?: string;
      avatar?: AvatarConfig;
      voiceEffect?: VoiceEffectType;
      speaking?: boolean;
      voiceLevel?: number;
      emote?: EmoteType;
    }
  | {
      type: 'player:swing';
      x: number;
      y: number;
      z: number;
      rotY: number;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'soundboard:trigger';
      soundId: SoundboardId;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'game:start';
    }
  | {
      type: 'game:hitCritter';
      critterId: string;
    }
  | {
      type: 'game:hitPlayer';
      targetId: string;
      kx: number;
      kz: number;
    }
  | {
      type: 'rtc:signal';
      toId: string;
      signal:
        | { kind: 'offer'; sdp: RTCSessionDescriptionInit }
        | { kind: 'answer'; sdp: RTCSessionDescriptionInit }
        | { kind: 'ice'; candidate: RTCIceCandidateInit };
    };

export type ServerWsMessage =
  | {
      type: 'room:joined';
      selfId: string;
      roomId: string;
      players: PlayerState[];
      messages: ChatMessage[];
      game: GameState;
    }
  | {
      type: 'player:joined';
      player: PlayerState;
    }
  | {
      type: 'player:left';
      playerId: string;
    }
  | {
      type: 'player:moved';
      playerId: string;
      pos: PlayerTransform;
      isOnStage: boolean;
    }
  | {
      type: 'player:updated';
      playerId: string;
      patch: Partial<PlayerState>;
    }
  | {
      type: 'player:swung';
      playerId: string;
      x: number;
      y: number;
      z: number;
      rotY: number;
    }
  | {
      type: 'chat:message';
      message: ChatMessage;
    }
  | {
      type: 'soundboard:trigger';
      playerId: string;
      soundId: SoundboardId;
      x: number;
      y: number;
      z: number;
    }
  | {
      type: 'game:started';
      game: GameState;
    }
  | {
      type: 'game:tick';
      timeLeft: number;
      standings: GameStanding[];
    }
  | {
      type: 'game:crittersSync';
      critters: CritterItem[];
    }
  | {
      type: 'game:critterHit';
      critterId: string;
      kind: CritterKind;
      x: number;
      z: number;
      playerId: string;
      points: number;
      standings: GameStanding[];
    }
  | {
      type: 'game:playerHit';
      attackerId: string;
      targetId: string;
      kx: number;
      kz: number;
      points: number;
      standings: GameStanding[];
    }
  | {
      type: 'game:snakeHit';
      targetId: string;
      kx: number;
      kz: number;
      damage: number;
      standings: GameStanding[];
    }
  | {
      type: 'game:ended';
      standings: GameStanding[];
    }
  | {
      type: 'rtc:signal';
      fromId: string;
      signal:
        | { kind: 'offer'; sdp: RTCSessionDescriptionInit }
        | { kind: 'answer'; sdp: RTCSessionDescriptionInit }
        | { kind: 'ice'; candidate: RTCIceCandidateInit };
    };

export const VOICE_EFFECTS: { id: VoiceEffectType; label: string; hint: string }[] = [
  { id: 'natural', label: 'Natural', hint: 'Clean studio mic' },
  { id: 'robot', label: 'Robot', hint: 'Vocoder ring mod' },
  { id: 'helium', label: 'Helium', hint: 'High pitch lift' },
  { id: 'deep', label: 'Deep Bass', hint: 'Sub-octave tone' },
  { id: 'radio', label: 'Radio', hint: 'Walkie-talkie grit' },
  { id: 'cathedral', label: 'Hall', hint: 'Stage reverb' },
];
