import { useEffect, useState } from 'react';
import { ArrowRight, Dices, Sliders, Users } from 'lucide-react';
import { CARTOON_PRESETS, type AvatarConfig } from '../types/room.ts';
import { AvatarCustomizerDrawer } from './AvatarCustomizerDrawer.tsx';

interface ActiveRoomSummary {
  roomId: string;
  players: number;
  gamePhase: string;
}

interface TitleLobbyOverlayProps {
  roomId: string;
  name: string;
  avatar: AvatarConfig;
  customizing: boolean;
  onChangeRoomId: (roomId: string) => void;
  onChangeName: (name: string) => void;
  onChangeAvatar: (avatar: AvatarConfig) => void;
  onToggleCustomizing: (open: boolean) => void;
  onEnterRoom: () => void;
}

export function TitleLobbyOverlay({
  roomId,
  name,
  avatar,
  customizing,
  onChangeRoomId,
  onChangeName,
  onChangeAvatar,
  onToggleCustomizing,
  onEnterRoom,
}: TitleLobbyOverlayProps) {
  const [activeRooms, setActiveRooms] = useState<ActiveRoomSummary[]>([]);

  useEffect(() => {
    let active = true;
    fetch('/api/rooms/active')
      .then((res) => {
        const ct = res.headers.get('content-type') || '';
        return res.ok && ct.includes('application/json') ? res.json() : { rooms: [] };
      })
      .then((data: { rooms?: ActiveRoomSummary[] }) => {
        if (active && Array.isArray(data.rooms)) {
          setActiveRooms(data.rooms);
        }
      })
      .catch(() => {
        // Static hosting fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const rollRoomNumber = () => {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    onChangeRoomId(code);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-5 md:p-9">
      <div className="flex flex-col lg:flex-row items-start justify-between gap-6 w-full">
        <div className="pointer-events-auto w-full max-w-[430px] rounded-2xl bg-[#111622]/94 border border-slate-700/60 shadow-2xl p-6">
          {/* Bespoke SVG Title Lockup */}
          <div className="flex items-center gap-3.5 mb-3">
            <svg
              width="38"
              height="38"
              viewBox="0 0 40 40"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="40" height="40" rx="10" fill="#182030" />
              <circle cx="20" cy="20" r="13" stroke="#334155" strokeWidth="1.5" />
              <path
                d="M11 22V18M15.5 26V14M20 29V11M24.5 25V15M29 22V18"
                stroke="#F59E0B"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-50 leading-none">
                EchoPlaza
              </h1>
              <p className="text-xs text-slate-400 mt-1">
                Senior Room · Voice FX · Hell Slugger Bash
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed mb-4">
            Pick an anime or cartoon character, enter any room code with friends (no login), and bash
            running mice, cockroaches, or each other for points.
          </p>

          {/* Cartoon & Anime Character Quick-Pick in Lobby */}
          <div className="mb-4">
            <span className="block text-xs font-medium text-slate-300 mb-2">
              Quick Character Select
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {CARTOON_PRESETS.map((preset) => {
                const isSelected =
                  avatar.hair === preset.avatar.hair &&
                  avatar.gender === preset.avatar.gender &&
                  avatar.outfitColor === preset.avatar.outfitColor;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeAvatar(preset.avatar)}
                    className={`px-2 py-2 rounded-xl text-left transition-colors cursor-pointer border ${
                      isSelected
                        ? 'bg-amber-500 text-slate-950 border-amber-300 font-semibold'
                        : 'bg-[#0b0e14]/90 hover:bg-slate-800 text-slate-200 border-slate-700/70'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: preset.avatar.outfitColor }}
                      />
                      <span className="text-xs truncate">{preset.label}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onEnterRoom();
            }}
            className="space-y-3"
          >
            <div>
              <label
                htmlFor="lobby-room-input"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Room Number or Code
              </label>
              <div className="flex gap-2">
                <input
                  id="lobby-room-input"
                  type="text"
                  maxLength={16}
                  value={roomId}
                  onChange={(e) => onChangeRoomId(e.target.value.toUpperCase())}
                  placeholder="404"
                  className="font-mono-num flex-1 px-3.5 py-2.5 rounded-xl bg-[#0b0e14] border border-slate-700 text-base font-semibold tracking-wider text-amber-300 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={rollRoomNumber}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  title="Generate random room number"
                >
                  <Dices className="w-4 h-4" />
                  <span>Random</span>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="lobby-name-input"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Anonymous Name
              </label>
              <input
                id="lobby-name-input"
                type="text"
                maxLength={18}
                value={name}
                onChange={(e) => onChangeName(e.target.value)}
                placeholder="Guest-404"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0e14] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-emerald-400"
              />
            </div>

            {activeRooms.length > 0 && (
              <div className="pt-0.5">
                <span className="block text-xs text-slate-400 mb-1.5">Active Rooms</span>
                <div className="flex flex-wrap gap-1.5">
                  {activeRooms.map((r) => (
                    <button
                      key={r.roomId}
                      type="button"
                      onClick={() => onChangeRoomId(r.roomId)}
                      className="font-mono-num px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700/70 text-xs text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>#{r.roomId}</span>
                      <span className="text-slate-400">·</span>
                      <Users className="w-3 h-3 text-emerald-400" />
                      <span>{r.players}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1.5">
              <button
                type="submit"
                className="flex-1 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Enter Room</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onToggleCustomizing(!customizing)}
                className={`px-4 py-3 rounded-xl border text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  customizing
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                    : 'bg-slate-800/90 hover:bg-slate-700 text-slate-100 border-slate-700'
                }`}
              >
                <Sliders className="w-4 h-4" />
                <span>Customize</span>
              </button>
            </div>
          </form>
        </div>

        {customizing && (
          <AvatarCustomizerDrawer
            avatar={avatar}
            name={name}
            onChangeName={onChangeName}
            onChangeAvatar={onChangeAvatar}
            onClose={() => onToggleCustomizing(false)}
          />
        )}
      </div>

      <div className="flex items-center justify-center">
        <p className="text-xs text-slate-100 tracking-wide bg-[#111622]/90 px-4 py-1.5 rounded-lg border border-slate-700/70">
          WASD Move · Space Jump · F or Click to Swing Bat · Drag Orbit · Esc Menu
        </p>
      </div>
    </div>
  );
}
