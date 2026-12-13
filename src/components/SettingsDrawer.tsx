import {
  Headphones,
  MessageSquare,
  Mic,
  MicOff,
  Music,
  Sliders,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  VOICE_EFFECTS,
  type EmoteType,
  type SoundboardId,
  type VoiceEffectType,
} from '../types/room.ts';

interface SettingsDrawerProps {
  micActive: boolean;
  micMuted: boolean;
  monitorEnabled: boolean;
  audioMuted: boolean;
  musicEnabled: boolean;
  voiceEffect: VoiceEffectType;
  unreadChat: number;
  chatOpen: boolean;
  customizerOpen: boolean;
  onSwingBat: () => void;
  onToggleMic: () => void;
  onToggleMonitor: () => void;
  onToggleAudioMuted: () => void;
  onToggleMusic: () => void;
  onChangeVoiceEffect: (effect: VoiceEffectType) => void;
  onTriggerEmote: (emote: EmoteType) => void;
  onTriggerSoundboard: (soundId: SoundboardId) => void;
  onToggleChat: () => void;
  onToggleCustomizer: () => void;
  onClose: () => void;
}

export function SettingsDrawer({
  micActive,
  micMuted,
  monitorEnabled,
  audioMuted,
  musicEnabled,
  voiceEffect,
  unreadChat,
  chatOpen,
  customizerOpen,
  onSwingBat,
  onToggleMic,
  onToggleMonitor,
  onToggleAudioMuted,
  onToggleMusic,
  onChangeVoiceEffect,
  onTriggerEmote,
  onTriggerSoundboard,
  onToggleChat,
  onToggleCustomizer,
  onClose,
}: SettingsDrawerProps) {
  return (
    <div className="pointer-events-auto fixed top-16 right-4 z-30 w-[340px] max-w-[92vw] max-h-[82vh] overflow-y-auto thin-scroll rounded-2xl bg-[#111622]/96 border border-slate-700/70 shadow-2xl p-5 text-slate-100">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-base font-bold">Room Controls & Settings</h2>
          <p className="text-xs text-slate-400">Voice FX, Emotes, Avatar & Chat</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          aria-label="Close Settings"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-4">
        {/* Combat & Quick Panels */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              onSwingBat();
              onClose();
            }}
            className="px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Swords className="w-3.5 h-3.5" />
            <span>Swing (F)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleCustomizer();
              onClose();
            }}
            className={`px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              customizerOpen
                ? 'bg-emerald-500 text-slate-950 font-semibold'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Avatar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleChat();
              onClose();
            }}
            className={`px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              chatOpen
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat</span>
            {unreadChat > 0 && !chatOpen && (
              <span className="font-mono-num px-1.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold">
                {unreadChat}
              </span>
            )}
          </button>
        </div>

        {/* Voice & Audio Controls */}
        <div className="pt-2 border-t border-slate-800 space-y-2.5">
          <span className="block text-xs font-medium text-slate-300">Voice & Audio</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleMic}
              className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                !micActive || micMuted
                  ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
            >
              {!micActive || micMuted ? (
                <MicOff className="w-3.5 h-3.5" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
              <span>{!micActive ? 'Enable Mic' : micMuted ? 'Mic Muted' : 'Mic Live'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMonitor}
              className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                monitorEnabled
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>Self-Monitor</span>
            </button>

            <button
              type="button"
              onClick={onToggleMusic}
              className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                musicEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
              }`}
            >
              <Music className="w-3.5 h-3.5" />
              <span>{musicEnabled ? 'Music: On' : 'Music: Off'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleAudioMuted}
              className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                audioMuted
                  ? 'bg-rose-500/90 text-white'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{audioMuted ? 'Audio Muted' : 'Room Audio'}</span>
            </button>
          </div>

          <div>
            <label htmlFor="settings-voice-fx" className="block text-xs text-slate-400 mb-1.5">
              Voice Effect
            </label>
            <select
              id="settings-voice-fx"
              value={voiceEffect}
              onChange={(e) => {
                onChangeVoiceEffect(e.target.value as VoiceEffectType);
                e.currentTarget.blur();
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#0b0e14] border border-slate-700 text-xs font-medium text-slate-100 focus:outline-none focus:border-amber-400 cursor-pointer"
            >
              {VOICE_EFFECTS.map((fx) => (
                <option key={fx.id} value={fx.id}>
                  {fx.label} — {fx.hint}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Emotes */}
        <div className="pt-2 border-t border-slate-800">
          <span className="block text-xs font-medium text-slate-300 mb-2">Emotes</span>
          <div className="grid grid-cols-3 gap-2">
            {(['wave', 'dance', 'cheer'] as const).map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onTriggerEmote(em)}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 capitalize transition-colors cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        </div>

        {/* Soundboard */}
        <div className="pt-2 border-t border-slate-800">
          <span className="block text-xs font-medium text-slate-300 mb-2">Room Soundboard</span>
          <div className="grid grid-cols-3 gap-2">
            {(['chime', 'bass', 'clap'] as const).map((snd) => (
              <button
                key={snd}
                type="button"
                onClick={() => onTriggerSoundboard(snd)}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-amber-300 capitalize transition-colors cursor-pointer"
              >
                {snd}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
