/** Turns fingers, mouse, wheel and keys into a few simple wishes. Knows nothing about maps. */
export interface Wishes {
  /** Something was touched: stop flying. */
  start(px: number, py: number): void;
  /** Keep the place that was under the first position under the second one. */
  drag(fromX: number, fromY: number, toX: number, toY: number): void;
  release(px: number, py: number, velocityX: number, velocityY: number): void;
  /** `factor` below 1 comes closer. The place under the pixel stays where it is. */
  zoom(factor: number, px: number, py: number, isSmooth: boolean): void;
  turn(bearingDeg: number, pitchDeg: number, isSmooth: boolean): void;
  tap(px: number, py: number): void;
  /** Move by a share of the picture, for keys. */
  step(right: number, up: number): void;
}

const TAP_PX = 6;
const TAP_MS = 350;
const DOUBLE_TAP_MS = 300;
const DEGREES_PER_PX = 0.35;

interface Finger {
  x: number;
  y: number;
}

export function listen(area: HTMLElement, wishes: Wishes): () => void {
  const fingers = new Map<number, Finger>();
  let mode: 'pan' | 'turn' | 'pinch' | 'tilt' = 'pan';
  let pinch = { distance: 0, angle: 0, x: 0, y: 0 };
  let began = { x: 0, y: 0, at: 0, isTap: false };
  let velocity = { x: 0, y: 0, at: 0 };
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = new AbortController();
  const options = { signal: stop.signal };

  const place = (event: { clientX: number; clientY: number }): Finger => {
    const box = area.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const pinchNow = () => {
    const [a, b] = [...fingers.values()];
    if (!a || !b) return pinch;
    return {
      distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  };

  area.addEventListener(
    'pointerdown',
    (event) => {
      const at = place(event);
      area.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, at);
      velocity = { x: 0, y: 0, at: event.timeStamp };
      if (fingers.size === 1) {
        mode = event.button > 0 || event.ctrlKey || event.shiftKey ? 'turn' : 'pan';
        began = { ...at, at: event.timeStamp, isTap: mode === 'pan' };
        wishes.start(at.x, at.y);
      } else {
        began.isTap = false;
        mode = 'pinch';
        pinch = pinchNow();
        wishes.start(pinch.x, pinch.y);
        // Two fingers side by side that move up or down together tilt the map.
        const isLevel = Math.abs(Math.sin((pinch.angle * Math.PI) / 180)) < 0.4;
        if (isLevel) mode = 'tilt';
      }
    },
    options,
  );

  area.addEventListener(
    'pointermove',
    (event) => {
      const before = fingers.get(event.pointerId);
      if (!before) return;
      const at = place(event);
      const [dx, dy] = [at.x - before.x, at.y - before.y];
      if (began.isTap && Math.hypot(at.x - began.x, at.y - began.y) < TAP_PX) return;
      began.isTap = false;
      fingers.set(event.pointerId, at);
      if (fingers.size === 1 && mode === 'pan') {
        wishes.drag(before.x, before.y, at.x, at.y);
        const ms = Math.max(1, event.timeStamp - velocity.at);
        const keep = Math.exp(-ms / 40);
        velocity = {
          x: velocity.x * keep + (dx / ms) * (1 - keep),
          y: velocity.y * keep + (dy / ms) * (1 - keep),
          at: event.timeStamp,
        };
      } else if (fingers.size === 1 && mode === 'turn') {
        wishes.turn(-dx * DEGREES_PER_PX, -dy * DEGREES_PER_PX, false);
      } else if (fingers.size === 2) {
        const now = pinchNow();
        const spread = Math.abs(Math.log(now.distance / pinch.distance));
        const twist = Math.abs(((now.angle - pinch.angle + 540) % 360) - 180);
        // Fingers that spread or twist did not mean to tilt.
        if (mode === 'tilt' && (spread > 0.06 || twist > 6)) mode = 'pinch';
        if (mode === 'tilt') {
          wishes.turn(0, (-dy / 2) * DEGREES_PER_PX * 1.4, false);
          pinch = { ...pinch, x: now.x, y: now.y };
          return;
        }
        wishes.drag(pinch.x, pinch.y, now.x, now.y);
        wishes.zoom(pinch.distance / now.distance, now.x, now.y, false);
        wishes.turn(((pinch.angle - now.angle + 540) % 360) - 180, 0, false);
        pinch = now;
      }
    },
    options,
  );

  const lift = (event: PointerEvent) => {
    if (!fingers.delete(event.pointerId)) return;
    if (fingers.size > 0) {
      // The finger that stays goes on moving the map from where it is.
      mode = 'pan';
      velocity = { x: 0, y: 0, at: event.timeStamp };
      const [left] = fingers.values();
      if (left) wishes.start(left.x, left.y);
      return;
    }
    if (began.isTap && event.type === 'pointerup' && event.timeStamp - began.at < TAP_MS) {
      const { x, y } = began;
      if (tapTimer === undefined) {
        tapTimer = setTimeout(() => {
          tapTimer = undefined;
          wishes.tap(x, y);
        }, DOUBLE_TAP_MS);
      } else {
        clearTimeout(tapTimer);
        tapTimer = undefined;
        wishes.zoom(0.45, x, y, true);
      }
    } else if (mode === 'pan' && event.timeStamp - velocity.at < 60) {
      const { x, y } = place(event);
      wishes.release(x, y, velocity.x, velocity.y);
    }
  };
  area.addEventListener('pointerup', lift, options);
  area.addEventListener('pointercancel', lift, options);
  area.addEventListener('contextmenu', (event) => event.preventDefault(), options);

  area.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const { x, y } = place(event);
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 30 : 1;
      const amount = Math.min(240, Math.max(-240, event.deltaY * lines));
      // A pinch on a touchpad arrives as a wheel with Ctrl, in much smaller steps.
      wishes.zoom(Math.exp(amount * (event.ctrlKey ? 0.01 : 0.0016)), x, y, true);
    },
    { ...options, passive: false },
  );

  area.addEventListener(
    'keydown',
    (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const [x, y] = [area.clientWidth / 2, area.clientHeight / 2];
      const actions: Record<string, () => void> = {
        ArrowLeft: () => (event.shiftKey ? wishes.turn(-15, 0, true) : wishes.step(-1, 0)),
        ArrowRight: () => (event.shiftKey ? wishes.turn(15, 0, true) : wishes.step(1, 0)),
        ArrowUp: () => (event.shiftKey ? wishes.turn(0, 8, true) : wishes.step(0, 1)),
        ArrowDown: () => (event.shiftKey ? wishes.turn(0, -8, true) : wishes.step(0, -1)),
        '+': () => wishes.zoom(0.7, x, y, true),
        '=': () => wishes.zoom(0.7, x, y, true),
        '-': () => wishes.zoom(1 / 0.7, x, y, true),
        Enter: () => wishes.tap(x, y),
      };
      const action = actions[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    },
    options,
  );
  return () => {
    clearTimeout(tapTimer);
    stop.abort();
  };
}
