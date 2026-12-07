import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../game/audio';
import { ACTIONS, doAction } from '../game/engine';
import { RT } from '../game/state';
import type { Direction } from '../game/types';

interface TouchControlsProps {
  visible: boolean;
  onToggleBiuro: () => void;
}

function directionFromPoint(rect: DOMRect, clientX: number, clientY: number): Direction | null {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = clientX - cx;
  const dy = clientY - cy;
  if (Math.hypot(dx, dy) < rect.width * 0.1) {
    return null;
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'down' : 'up';
}

export function TouchControls({ visible, onToggleBiuro }: TouchControlsProps) {
  const dpadRef = useRef<HTMLDivElement>(null);
  const activeTouchIdRef = useRef<number | null>(null);
  const [activeDir, setActiveDir] = useState<Direction | null>(null);

  const actionBtnRef = useRef<HTMLButtonElement>(null);
  const switchBtnRef = useRef<HTMLButtonElement>(null);
  const workerBtnRef = useRef<HTMLButtonElement>(null);
  const biuroBtnRef = useRef<HTMLButtonElement>(null);

  const lastTouchFireRef = useRef<Record<string, number>>({});
  const onToggleBiuroRef = useRef(onToggleBiuro);
  onToggleBiuroRef.current = onToggleBiuro;

  useEffect(() => {
    if (!visible) {
      activeTouchIdRef.current = null;
      RT.touchDir = null;
      setActiveDir(null);
      return;
    }

    const dpadEl = dpadRef.current;
    if (!dpadEl) return;

    const applyTouchPoint = (clientX: number, clientY: number) => {
      const rect = dpadEl.getBoundingClientRect();
      const dir = directionFromPoint(rect, clientX, clientY);
      RT.touchDir = dir;
      if (dir) RT.target = null;
      setActiveDir(dir);
    };

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      soundEngine.unlock();
      if (activeTouchIdRef.current === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        activeTouchIdRef.current = t.identifier;
        applyTouchPoint(t.clientX, t.clientY);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      const tid = activeTouchIdRef.current;
      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        if (tid === null || t.identifier === tid) {
          activeTouchIdRef.current = t.identifier;
          applyTouchPoint(t.clientX, t.clientY);
          return;
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      const tid = activeTouchIdRef.current;
      let stillActive = false;
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === tid) {
          stillActive = true;
          break;
        }
      }
      if (!stillActive) {
        activeTouchIdRef.current = null;
        RT.touchDir = null;
        setActiveDir(null);
      }
    };

    dpadEl.addEventListener('touchstart', onTouchStart, { passive: false });
    dpadEl.addEventListener('touchmove', onTouchMove, { passive: false });
    dpadEl.addEventListener('touchend', onTouchEnd, { passive: false });
    dpadEl.addEventListener('touchcancel', onTouchEnd, { passive: false });

    return () => {
      dpadEl.removeEventListener('touchstart', onTouchStart);
      dpadEl.removeEventListener('touchmove', onTouchMove);
      dpadEl.removeEventListener('touchend', onTouchEnd);
      dpadEl.removeEventListener('touchcancel', onTouchEnd);
      RT.touchDir = null;
      setActiveDir(null);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const bindings: Array<[HTMLButtonElement | null, string, () => void]> = [
      [actionBtnRef.current, 'action', () => doAction()],
      [switchBtnRef.current, 'switch', () => ACTIONS.switchVehicle()],
      [workerBtnRef.current, 'worker', () => ACTIONS.assignWorker()],
      [biuroBtnRef.current, 'biuro', () => onToggleBiuroRef.current()],
    ];

    const cleanups: Array<() => void> = [];
    bindings.forEach(([el, key, fn]) => {
      if (!el) return;
      const handleTouchStart = (e: TouchEvent) => {
        e.preventDefault();
        soundEngine.unlock();
        lastTouchFireRef.current[key] = performance.now();
        fn();
      };
      const handleTouchEnd = (e: TouchEvent) => {
        e.preventDefault();
      };
      el.addEventListener('touchstart', handleTouchStart, { passive: false });
      el.addEventListener('touchend', handleTouchEnd, { passive: false });
      cleanups.push(() => {
        el.removeEventListener('touchstart', handleTouchStart);
        el.removeEventListener('touchend', handleTouchEnd);
      });
    });

    return () => cleanups.forEach((c) => c());
  }, [visible]);

  if (!visible) return null;

  const fireClickFallback = (key: string, fn: () => void) => {
    const last = lastTouchFireRef.current[key] || 0;
    if (performance.now() - last < 350) return;
    soundEngine.unlock();
    fn();
  };

  const handleMouseDirStart = (dir: Direction) => (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    soundEngine.unlock();
    RT.touchDir = dir;
    RT.target = null;
    setActiveDir(dir);
  };

  const handleMouseDirStop = () => {
    RT.touchDir = null;
    setActiveDir(null);
  };

  return (
    <>
      <div className="touch-overlay-dpad" ref={dpadRef} aria-label="Krzyżak sterowania pojazdem">
        <span />
        <button
          type="button"
          className={`touch-dir-btn${activeDir === 'up' ? ' active' : ''}`}
          aria-label="Jedź w górę"
          onMouseDown={handleMouseDirStart('up')}
          onMouseUp={handleMouseDirStop}
          onMouseLeave={handleMouseDirStop}
        >
          ▲
        </button>
        <span />
        <button
          type="button"
          className={`touch-dir-btn${activeDir === 'left' ? ' active' : ''}`}
          aria-label="Jedź w lewo"
          onMouseDown={handleMouseDirStart('left')}
          onMouseUp={handleMouseDirStop}
          onMouseLeave={handleMouseDirStop}
        >
          ◀
        </button>
        <div className="touch-dpad-center" aria-hidden="true">
          ●
        </div>
        <button
          type="button"
          className={`touch-dir-btn${activeDir === 'right' ? ' active' : ''}`}
          aria-label="Jedź w prawo"
          onMouseDown={handleMouseDirStart('right')}
          onMouseUp={handleMouseDirStop}
          onMouseLeave={handleMouseDirStop}
        >
          ▶
        </button>
        <span />
        <button
          type="button"
          className={`touch-dir-btn${activeDir === 'down' ? ' active' : ''}`}
          aria-label="Jedź w dół"
          onMouseDown={handleMouseDirStart('down')}
          onMouseUp={handleMouseDirStop}
          onMouseLeave={handleMouseDirStop}
        >
          ▼
        </button>
        <span />
      </div>

      <div className="touch-overlay-actions" aria-label="Szybkie akcje dotykowe">
        <div className="touch-mini-actions">
          <button
            ref={biuroBtnRef}
            type="button"
            className="touch-act-btn"
            onClick={(e) => {
              fireClickFallback('biuro', () => onToggleBiuro());
              e.currentTarget.blur();
            }}
          >
            [TAB] BIURO
          </button>
          <button
            ref={workerBtnRef}
            type="button"
            className="touch-act-btn"
            onClick={(e) => {
              fireClickFallback('worker', () => ACTIONS.assignWorker());
              e.currentTarget.blur();
            }}
          >
            [H] PRACOWNIK
          </button>
          <button
            ref={switchBtnRef}
            type="button"
            className="touch-act-btn"
            onClick={(e) => {
              fireClickFallback('switch', () => ACTIONS.switchVehicle());
              e.currentTarget.blur();
            }}
          >
            [T] POJAZD
          </button>
        </div>
        <button
          ref={actionBtnRef}
          type="button"
          className="touch-primary-btn"
          onClick={(e) => {
            fireClickFallback('action', () => doAction());
            e.currentTarget.blur();
          }}
        >
          AKCJA / PRACA
        </button>
      </div>
    </>
  );
}
