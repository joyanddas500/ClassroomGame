import { LogOut, Play, RotateCcw, Trophy, X } from 'lucide-react';
import type { GameStanding } from '../types/room.ts';

interface PauseMenuModalProps {
  roomId: string;
  onResume: () => void;
  onLeaveRoom: () => void;
  onOpenCustomizer: () => void;
}

export function PauseMenuModal({
  roomId,
  onResume,
  onLeaveRoom,
  onOpenCustomizer,
}: PauseMenuModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111622] border border-slate-700/80 shadow-2xl p-6 text-slate-100">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-display text-xl font-bold">Room #{roomId}</h2>
            <p className="text-xs text-slate-400 mt-0.5">Paused · Press Esc to resume</p>
          </div>
          <button
            type="button"
            onClick={onResume}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            aria-label="Resume"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs text-slate-300 mb-5 p-3.5 rounded-xl bg-[#0b0e14] border border-slate-800">
          <p>WASD / Arrows — Move · Shift — Sprint · Space — Jump</p>
          <p>F / E / Click — Swing Hell Slugger Bat</p>
          <p>Mice (+25), Roaches (+15), Big Snakes (+50, dodge bites -10!), Rivals (+30)</p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>Resume Hangout</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onResume();
              onOpenCustomizer();
            }}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium text-sm transition-colors cursor-pointer"
          >
            Customize Anime Avatar
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-rose-950/70 border border-slate-800 text-rose-300 font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Switch Room</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface GameResultsModalProps {
  standings: GameStanding[];
  selfId: string;
  onPlayAgain: () => void;
  onDismiss: () => void;
}

export function GameResultsModal({
  standings,
  selfId,
  onPlayAgain,
  onDismiss,
}: GameResultsModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111622] border border-slate-700/80 shadow-2xl p-6 text-slate-100">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold">Slugger Bash Complete</h2>
            <p className="text-xs text-slate-400">Final SENIOR room standings</p>
          </div>
        </div>

        <div className="space-y-2 mb-5 max-h-60 overflow-y-auto thin-scroll">
          {standings.map((entry, idx) => (
            <div
              key={entry.id}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border ${
                entry.id === selfId
                  ? 'bg-amber-500/10 border-amber-500/40'
                  : 'bg-[#0b0e14] border-slate-800'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono-num text-xs font-bold text-slate-400 w-5">
                  #{idx + 1}
                </span>
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: entry.accentColor }}
                />
                <span className="text-sm font-medium truncate">
                  {entry.name}
                  {entry.id === selfId ? ' (You)' : ''}
                </span>
              </div>
              <span className="font-mono-num text-sm font-bold text-amber-300">
                {entry.score}
              </span>
            </div>
          ))}
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Play Again</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium transition-colors cursor-pointer"
          >
            Back to Room
          </button>
        </div>
      </div>
    </div>
  );
}
