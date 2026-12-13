import { Shuffle, X } from 'lucide-react';
import {
  CARTOON_PRESETS,
  type AvatarConfig,
  type AvatarGender,
  type AvatarHair,
  type BatStyle,
} from '../types/room.ts';

interface AvatarCustomizerDrawerProps {
  avatar: AvatarConfig;
  name: string;
  onChangeName: (name: string) => void;
  onChangeAvatar: (avatar: AvatarConfig) => void;
  onClose: () => void;
}

const GENDERS: { id: AvatarGender; label: string }[] = [
  { id: 'girl', label: 'Chibi Girl' },
  { id: 'boy', label: 'Chibi Boy' },
];

const HAIRS: { id: AvatarHair; label: string }[] = [
  { id: 'headphones', label: 'Headphones' },
  { id: 'layered', label: 'Layered Boy' },
  { id: 'spiky', label: 'Spiky Hero' },
  { id: 'twintails', label: 'Twin-Tails' },
  { id: 'bob', label: 'Long Bob' },
  { id: 'sweep', label: 'Side Sweep' },
  { id: 'straw_hat', label: 'Straw Hat' },
  { id: 'bandana', label: 'Bandana' },
  { id: 'cat_hood', label: 'Cat Hood' },
  { id: 'wizard', label: 'Wizard Hat' },
];

const BATS: { id: BatStyle; label: string }[] = [
  { id: 'hell_slugger', label: 'Hell Slugger' },
  { id: 'golden_slugger', label: 'Gold Spiked' },
  { id: 'classic_wood', label: 'Maple Bat' },
  { id: 'bamboo', label: 'Bamboo' },
];

const SKIN_SWATCHES = ['#fde2d2', '#fce0ce', '#e5b899', '#c9936d', '#8d5524'];
const HAIR_SWATCHES = ['#7a5443', '#f59e0b', '#f472b6', '#1e293b', '#6366f1', '#e2e8f0'];
const OUTFIT_SWATCHES = ['#f4979c', '#4f95f0', '#be123c', '#15803d', '#7c3aed', '#d97706'];
const EYE_SWATCHES = ['#5c3322', '#38bdf8', '#ec4899', '#10b981', '#a855f7', '#ef4444'];

export function AvatarCustomizerDrawer({
  avatar,
  name,
  onChangeName,
  onChangeAvatar,
  onClose,
}: AvatarCustomizerDrawerProps) {
  const randomize = () => {
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    onChangeAvatar({
      gender: pick(GENDERS).id,
      hair: pick(HAIRS).id,
      bat: pick(BATS).id,
      skinColor: pick(SKIN_SWATCHES),
      hairColor: pick(HAIR_SWATCHES),
      outfitColor: pick(OUTFIT_SWATCHES),
      eyeColor: pick(EYE_SWATCHES),
    });
  };

  return (
    <div className="pointer-events-auto w-[360px] max-w-[92vw] max-h-[82vh] overflow-y-auto thin-scroll rounded-2xl bg-[#111622]/96 border border-slate-700/60 shadow-2xl p-5 text-slate-100">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight">Anime Avatar Studio</h2>
          <p className="text-xs text-slate-400">Drag 3D viewport to spin & inspect</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={randomize}
            className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
            title="Randomize character"
            aria-label="Randomize character"
          >
            <Shuffle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
            title="Close Avatar Studio"
            aria-label="Close Avatar Studio"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5" htmlFor="custom-name">
            Anonymous Name
          </label>
          <input
            id="custom-name"
            type="text"
            maxLength={18}
            value={name}
            onChange={(e) => onChangeName(e.target.value)}
            placeholder="Guest-404"
            className="w-full px-3 py-2 rounded-lg bg-[#0b0e14] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-300 mb-1.5">Character Presets</span>
          <div className="grid grid-cols-4 gap-1.5">
            {CARTOON_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChangeAvatar(preset.avatar)}
                className="px-2 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-xs font-medium text-slate-100 truncate transition-colors cursor-pointer border border-slate-700/60"
                title={preset.tagline}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-300 mb-1.5">Character Frame</span>
          <div className="grid grid-cols-2 gap-1.5">
            {GENDERS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onChangeAvatar({ ...avatar, gender: g.id })}
                className={`px-3 py-2 rounded-lg text-xs font-medium text-center transition-colors cursor-pointer ${
                  avatar.gender === g.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-slate-800/75 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-300 mb-1.5">Hair & Hats</span>
          <div className="grid grid-cols-2 gap-1.5">
            {HAIRS.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => onChangeAvatar({ ...avatar, hair: h.id })}
                className={`px-2.5 py-2 rounded-lg text-xs font-medium truncate transition-colors cursor-pointer ${
                  avatar.hair === h.id
                    ? 'bg-emerald-500 text-slate-950 font-semibold'
                    : 'bg-slate-800/75 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-300 mb-1.5">Equipped Bat</span>
          <div className="grid grid-cols-2 gap-1.5">
            {BATS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onChangeAvatar({ ...avatar, bat: b.id })}
                className={`px-2.5 py-2 rounded-lg text-xs font-medium truncate transition-colors cursor-pointer ${
                  avatar.bat === b.id
                    ? 'bg-rose-500 text-white font-semibold'
                    : 'bg-slate-800/75 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Skin</span>
            <div className="flex flex-wrap gap-1.5">
              {SKIN_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChangeAvatar({ ...avatar, skinColor: hex })}
                  aria-label={`Skin ${hex}`}
                  className={`w-6 h-6 rounded-md border cursor-pointer ${
                    avatar.skinColor === hex ? 'border-white scale-110' : 'border-slate-600/70'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Hair Color</span>
            <div className="flex flex-wrap gap-1.5">
              {HAIR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChangeAvatar({ ...avatar, hairColor: hex })}
                  aria-label={`Hair ${hex}`}
                  className={`w-6 h-6 rounded-md border cursor-pointer ${
                    avatar.hairColor === hex ? 'border-white scale-110' : 'border-slate-600/70'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Outfit</span>
            <div className="flex flex-wrap gap-1.5">
              {OUTFIT_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChangeAvatar({ ...avatar, outfitColor: hex })}
                  aria-label={`Outfit ${hex}`}
                  className={`w-6 h-6 rounded-md border cursor-pointer ${
                    avatar.outfitColor === hex ? 'border-white scale-110' : 'border-slate-600/70'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">Anime Eyes</span>
            <div className="flex flex-wrap gap-1.5">
              {EYE_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChangeAvatar({ ...avatar, eyeColor: hex })}
                  aria-label={`Eye ${hex}`}
                  className={`w-6 h-6 rounded-md border cursor-pointer ${
                    avatar.eyeColor === hex ? 'border-white scale-110' : 'border-slate-600/70'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
