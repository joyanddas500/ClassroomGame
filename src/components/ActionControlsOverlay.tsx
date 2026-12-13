import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUp, Swords } from 'lucide-react';

interface ActionControlsOverlayProps {
  joystickRef: MutableRefObject<{ x: number; y: number }>;
  cameraDragRef: MutableRefObject<{ dx: number; dy: number }>;
  onAttack: () => void;
  onJump: () => void;
}

function isTextFieldFocused(): boolean {
  const el = document.activeElement;
  return (
    (el instanceof HTMLInputElement && el.type !== 'range' && el.type !== 'checkbox') ||
    el instanceof HTMLTextAreaElement
  );
}

function releaseButtonFocus() {
  if (document.activeElement instanceof HTMLElement && !isTextFieldFocused()) {
    document.activeElement.blur();
  }
  window.focus();
}

export function ActionControlsOverlay({
  joystickRef,
  cameraDragRef,
  onAttack,
  onJump,
}: ActionControlsOverlayProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const attackPointerIdRef = useRef<number | null>(null);
  const attackStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const attackLastPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const attackIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attackInnerRef = useRef<HTMLDivElement | null>(null);
  const [touchAttackActive, setTouchAttackActive] = useState(false);

  const [keyAttackActive, setKeyAttackActive] = useState(false);
  const [keyJumpActive, setKeyJumpActive] = useState(false);

  // Reflect PC keyboard WASD/Arrows/Space/F/E visually on the on-screen controls too
  useEffect(() => {
    const held = new Set<string>();

    const syncKnobFromKeys = () => {
      if (activePointerIdRef.current !== null) return;
      const pad = padRef.current;
      const knob = knobRef.current;
      if (!pad || !knob) return;

      let kx = 0;
      let ky = 0;
      if (held.has('KeyW') || held.has('ArrowUp')) ky += 1;
      if (held.has('KeyS') || held.has('ArrowDown')) ky -= 1;
      if (held.has('KeyD') || held.has('ArrowRight')) kx += 1;
      if (held.has('KeyA') || held.has('ArrowLeft')) kx -= 1;

      const len = Math.hypot(kx, ky);
      if (len > 0) {
        kx /= len;
        ky /= len;
      }
      const maxRadius = pad.getBoundingClientRect().width * 0.36;
      knob.style.transform = `translate3d(${kx * maxRadius}px, ${-ky * maxRadius}px, 0)`;
    };

    const normalize = (e: KeyboardEvent) => {
      if (e.code) return e.code;
      const k = e.key.toLowerCase();
      if (k === 'w') return 'KeyW';
      if (k === 'a') return 'KeyA';
      if (k === 's') return 'KeyS';
      if (k === 'd') return 'KeyD';
      if (k === 'arrowup') return 'ArrowUp';
      if (k === 'arrowdown') return 'ArrowDown';
      if (k === 'arrowleft') return 'ArrowLeft';
      if (k === 'arrowright') return 'ArrowRight';
      if (k === ' ') return 'Space';
      if (k === 'f') return 'KeyF';
      if (k === 'e') return 'KeyE';
      return k;
    };

    const onDown = (e: KeyboardEvent) => {
      if (isTextFieldFocused()) return;
      const code = normalize(e);
      held.add(code);
      syncKnobFromKeys();
      if (code === 'KeyF' || code === 'KeyE') {
        setKeyAttackActive(true);
      }
      if (code === 'Space') {
        setKeyJumpActive(true);
      }
    };

    const onUp = (e: KeyboardEvent) => {
      const code = normalize(e);
      held.delete(code);
      syncKnobFromKeys();
      if (code === 'KeyF' || code === 'KeyE') {
        setKeyAttackActive(false);
      }
      if (code === 'Space') {
        setKeyJumpActive(false);
      }
    };

    const onBlur = () => {
      held.clear();
      setKeyAttackActive(false);
      setKeyJumpActive(false);
      syncKnobFromKeys();
    };

    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', onBlur);
      if (attackIntervalRef.current) {
        clearInterval(attackIntervalRef.current);
        attackIntervalRef.current = null;
      }
    };
  }, []);

  const updateKnobFromClient = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    const knob = knobRef.current;
    if (!pad || !knob) return;

    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = rect.width * 0.36;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    joystickRef.current.x = dx / maxRadius;
    joystickRef.current.y = -dy / maxRadius;
  };

  const resetKnob = () => {
    activePointerIdRef.current = null;
    joystickRef.current.x = 0;
    joystickRef.current.y = 0;
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
  };

  const handlePadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    releaseButtonFocus();
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateKnobFromClient(e.clientX, e.clientY);
  };

  const handlePadPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    updateKnobFromClient(e.clientX, e.clientY);
  };

  const handlePadPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resetKnob();
  };

  const stopAttackDrag = (e?: ReactPointerEvent<HTMLButtonElement>) => {
    if (attackIntervalRef.current) {
      clearInterval(attackIntervalRef.current);
      attackIntervalRef.current = null;
    }
    if (e && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    attackPointerIdRef.current = null;
    setTouchAttackActive(false);
    if (attackInnerRef.current) {
      attackInnerRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
  };

  const handleAttackPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    releaseButtonFocus();
    attackPointerIdRef.current = e.pointerId;
    attackStartPosRef.current = { x: e.clientX, y: e.clientY };
    attackLastPosRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
    setTouchAttackActive(true);

    onAttack();
    if (attackIntervalRef.current) clearInterval(attackIntervalRef.current);
    attackIntervalRef.current = setInterval(() => {
      onAttack();
    }, 355);
  };

  const handleAttackPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (attackPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();

    const dx = e.clientX - attackLastPosRef.current.x;
    const dy = e.clientY - attackLastPosRef.current.y;
    attackLastPosRef.current = { x: e.clientX, y: e.clientY };

    // Free Fire-style: dragging the Fire button in any direction rotates the camera view!
    cameraDragRef.current.dx += dx;
    cameraDragRef.current.dy += dy;

    if (attackInnerRef.current) {
      let ox = e.clientX - attackStartPosRef.current.x;
      let oy = e.clientY - attackStartPosRef.current.y;
      const dist = Math.hypot(ox, oy);
      const maxNudge = 11;
      if (dist > maxNudge) {
        ox = (ox / dist) * maxNudge;
        oy = (oy / dist) * maxNudge;
      }
      attackInnerRef.current.style.transform = `translate3d(${ox}px, ${oy}px, 0)`;
    }
  };

  const handleAttackPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (attackPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    stopAttackDrag(e);
  };

  const attackPressed = keyAttackActive || touchAttackActive;

  return (
    <div className="pointer-events-none fixed inset-x-5 bottom-5 z-20 flex items-end justify-between select-none">
      {/* Bottom-Left: Free Fire-style Movement Joystick (works via touch, mouse drag & WASD/Arrows) */}
      <div className="flex flex-col items-center gap-1.5">
        <div
          ref={padRef}
          onPointerDown={handlePadPointerDown}
          onPointerMove={handlePadPointerMove}
          onPointerUp={handlePadPointerUp}
          onPointerCancel={handlePadPointerUp}
          className="pointer-events-auto relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#0b0e14]/80 border-2 border-slate-400/40 shadow-2xl flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
          aria-label="Movement Joystick"
        >
          <div className="pointer-events-none absolute inset-4 rounded-full border border-slate-500/25" />
          <div className="pointer-events-none absolute top-2 w-1 h-2 rounded-full bg-slate-400/50" />
          <div className="pointer-events-none absolute bottom-2 w-1 h-2 rounded-full bg-slate-400/50" />
          <div className="pointer-events-none absolute left-2 h-1 w-2 rounded-full bg-slate-400/50" />
          <div className="pointer-events-none absolute right-2 h-1 w-2 rounded-full bg-slate-400/50" />

          <div
            ref={knobRef}
            className="pointer-events-none w-12 h-12 rounded-full bg-amber-400 border-2 border-white shadow-lg flex items-center justify-center transition-transform duration-75"
          >
            <div className="w-4 h-4 rounded-full bg-slate-950/35" />
          </div>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-300/85">
          Move · WASD
        </span>
      </div>

      {/* Bottom-Right: Free Fire-style Jump + Drag-to-Aim Attack Button */}
      <div className="flex items-end gap-3">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            releaseButtonFocus();
            onJump();
          }}
          className={`pointer-events-auto mb-2 w-14 h-14 rounded-full border-2 border-slate-500/60 shadow-xl text-slate-100 flex flex-col items-center justify-center touch-none cursor-pointer transition-transform ${
            keyJumpActive
              ? 'bg-slate-700 scale-92 border-amber-300'
              : 'bg-[#111622]/90 hover:bg-slate-800 active:scale-95'
          }`}
          aria-label="Jump"
          title="Jump (Space)"
        >
          <ArrowUp className="w-4 h-4 text-amber-300" />
          <span className="text-[9px] font-bold uppercase tracking-wider">Jump</span>
        </button>

        <button
          type="button"
          onPointerDown={handleAttackPointerDown}
          onPointerMove={handleAttackPointerMove}
          onPointerUp={handleAttackPointerUp}
          onPointerCancel={handleAttackPointerUp}
          className={`pointer-events-auto relative w-22 h-22 sm:w-24 sm:h-24 rounded-full border-3 border-rose-200/80 shadow-2xl text-white flex flex-col items-center justify-center touch-none cursor-grab active:cursor-grabbing transition-colors ${
            attackPressed
              ? 'bg-rose-500 ring-4 ring-rose-300/45'
              : 'bg-rose-600 hover:bg-rose-500'
          }`}
          aria-label="Attack and Drag to Rotate Camera"
          title="Hold to Attack · Drag to Rotate View (F)"
        >
          <div
            ref={attackInnerRef}
            className="pointer-events-none flex flex-col items-center justify-center gap-0.5"
          >
            <Swords className="w-7 h-7" />
            <span className="font-display text-[11px] font-bold uppercase tracking-wider">
              Attack (F)
            </span>
          </div>
        </button>
      </div>
    </div>
  );
}
