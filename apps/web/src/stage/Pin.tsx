import type { Coordinates } from '@kitnidoor/shared';
import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStage } from './stage.ts';

/** Positions come about every 5 seconds, so a bus keeps moving until the next one. */
const GLIDE_MS = 5000;
/** A larger gap would show the bus driving through houses. */
const LONGEST_GLIDE_DEG = 0.02;
const STEP_PX = 6;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-STEP_PX, 0],
  ArrowRight: [STEP_PX, 0],
  ArrowUp: [0, -STEP_PX],
  ArrowDown: [0, STEP_PX],
};

interface Props {
  at: Coordinates;
  className: string;
  children?: ReactNode;
  /** Moves smoothly to a new place. */
  isGliding?: boolean;
  /** Given for a handle that can be moved, with a name for it. */
  handle?: { label: string; onMove: (to: Coordinates) => void };
}
/** A page element that stands on the map at a place, whatever the camera does. */
export function Pin({ at, className, children, isGliding = false, handle }: Props) {
  const { map, isReady, pins, onMove } = useStage();
  const element = useRef<HTMLDivElement>(null);
  const shown = useRef<Coordinates>(at);
  const dragged = useRef(false);
  const [lng, lat] = at;

  useEffect(() => {
    const place = () => {
      const box = element.current;
      const seen = map.current?.screenOf(...shown.current);
      if (!box || dragged.current) return;
      box.style.visibility = seen ? '' : 'hidden';
      if (seen) box.style.translate = `${seen.x}px ${seen.y}px`;
    };
    const stopFollowing = onMove(place);
    const from = shown.current;
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const away = Math.hypot(lng - from[0], lat - from[1]);
    const canGlide = isGliding && !isCalm && away > 0 && away < LONGEST_GLIDE_DEG;
    let frame = 0;
    if (canGlide) {
      const startedAt = performance.now();
      frame = requestAnimationFrame(function step(now) {
        const share = Math.min(1, (now - startedAt) / GLIDE_MS);
        shown.current = [from[0] + (lng - from[0]) * share, from[1] + (lat - from[1]) * share];
        place();
        if (share < 1) frame = requestAnimationFrame(step);
      });
    } else {
      shown.current = [lng, lat];
      place();
    }
    return () => {
      stopFollowing();
      cancelAnimationFrame(frame);
    };
  }, [map, isReady, pins, onMove, isGliding, lng, lat]);

  if (!pins || !isReady) return null;
  if (!handle) {
    return createPortal(
      <div ref={element} className={`pin ${className}`}>
        {children}
      </div>,
      pins,
    );
  }

  const onScreen = ({ clientX, clientY }: PointerEvent) => {
    const { left, top } = pins.getBoundingClientRect();
    return [clientX - left, clientY - top] as const;
  };
  const moveTo = (px: number, py: number) => {
    const place = map.current?.placeAt(px, py);
    if (place) handle.onMove([place.lng, place.lat]);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = ARROWS[event.key];
    const seen = map.current?.screenOf(lng, lat);
    if (!step || !seen) return;
    event.preventDefault();
    moveTo(seen.x + step[0], seen.y + step[1]);
  };
  return createPortal(
    <div
      ref={element}
      className={`pin pin-handle ${className}`}
      role="button"
      tabIndex={0}
      aria-label={handle.label}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragged.current = true;
      }}
      onPointerMove={(event) => {
        if (!dragged.current) return;
        const [px, py] = onScreen(event);
        event.currentTarget.style.translate = `${px}px ${py}px`;
      }}
      onPointerUp={(event) => {
        if (!dragged.current) return;
        dragged.current = false;
        moveTo(...onScreen(event));
      }}
      onPointerCancel={() => {
        dragged.current = false;
      }}
    >
      {children}
    </div>,
    pins,
  );
}
