import { useEffect, useRef } from 'react';
import story from './story.json';
import { useTone } from './useTone.ts';

const COLOURS = {
  light: { street: '#d3dfdd', main: '#bccdca', dot: '#e4572e', line: '#0a6e6d', stop: '#ffffff' },
  dark: { street: '#14363b', main: '#1f4a4f', dot: '#ff8a5c', line: '#45e0d0', stop: '#051a1e' },
} as const;
/** What each step shows, from 0 to 1. */
interface Shown {
  /** The first ride moves from where the phone said it was to the road. */
  first: number;
  /** The other rides appear, and then move too. */
  others: number;
  snapped: number;
  line: number;
  stops: number;
}
const STEPS: readonly Shown[] = [
  { first: 0, others: 0, snapped: 0, line: 0, stops: 0 },
  { first: 1, others: 0, snapped: 0, line: 0, stops: 0 },
  { first: 1, others: 1, snapped: 1, line: 0, stops: 0 },
  { first: 1, others: 1, snapped: 1, line: 1, stops: 1 },
];
const PARTS = ['first', 'others', 'snapped', 'line', 'stops'] as const;
const PART_MS = 900;
const smooth = (share: number) => share * share * (3 - 2 * share);

/** Simulated phones on real roads. The dots end where our own matching puts them. */
export function StoryDrawing({ step }: { step: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tone = useTone();
  const shown = useRef<Shown>({ ...STEPS[0]! });

  useEffect(() => {
    const box = canvas.current;
    const paper = box?.getContext('2d');
    if (!box || !paper) return;
    const goal = STEPS[step] ?? STEPS[0]!;
    const now = shown.current;
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let before = performance.now();

    const draw = () => {
      const { clientWidth: width, clientHeight: height } = box;
      const ratio = Math.min(2, devicePixelRatio);
      if (box.width !== Math.round(width * ratio) || box.height !== Math.round(height * ratio)) {
        [box.width, box.height] = [Math.round(width * ratio), Math.round(height * ratio)];
      }
      const scale = Math.max(width / story.width, height / story.height);
      const left = (width - story.width * scale) / 2;
      const top = (height - story.height * scale) / 2;
      paper.setTransform(scale * ratio, 0, 0, scale * ratio, left * ratio, top * ratio);
      paper.clearRect(-left / scale, -top / scale, width / scale, height / scale);
      paper.lineCap = 'round';
      paper.lineJoin = 'round';
      const colours = COLOURS[tone];
      const follow = (line: readonly number[]) => {
        paper.beginPath();
        for (let at = 0; at < line.length; at += 2) paper.lineTo(line[at] ?? 0, line[at + 1] ?? 0);
      };
      for (const main of [0, 1]) {
        paper.strokeStyle = main ? colours.main : colours.street;
        paper.lineWidth = main ? 13 : 7;
        for (const [isMain, line] of story.streets as [number, number[]][]) {
          if (isMain !== main) continue;
          follow(line);
          paper.stroke();
        }
      }
      // The more rides there are, the smaller each dot. At the end they make room for the line.
      const faded = 1 - 0.6 * now.line;
      paper.fillStyle = colours.dot;
      for (const [index, ride] of story.rides.entries()) {
        const share = smooth(index === 0 ? now.first : now.snapped);
        paper.globalAlpha = index === 0 ? faded : 0.55 * now.others * faded;
        if (paper.globalAlpha === 0) continue;
        const radius = index === 0 ? 6.5 - 2.5 * now.others : 4;
        paper.beginPath();
        for (let at = 0; at < ride.length; at += 4) {
          const [x = 0, y = 0, onX = 0, onY = 0] = ride.slice(at, at + 4);
          const [dotX, dotY] = [x + (onX - x) * share, y + (onY - y) * share];
          paper.moveTo(dotX + radius, dotY);
          paper.arc(dotX, dotY, radius, 0, 2 * Math.PI);
        }
        paper.fill();
      }
      paper.globalAlpha = 1;
      if (now.line > 0) {
        const { line } = story;
        let lengthM = 0;
        for (let at = 2; at < line.length; at += 2) {
          lengthM += Math.hypot(line[at]! - line[at - 2]!, line[at + 1]! - line[at - 1]!);
        }
        paper.setLineDash([lengthM * smooth(now.line), lengthM * 2]);
        paper.strokeStyle = colours.line;
        paper.lineWidth = 11;
        follow(line);
        paper.stroke();
        paper.setLineDash([]);
      }
      for (const [x = 0, y = 0] of story.stops) {
        paper.beginPath();
        paper.arc(x, y, 12 * smooth(now.stops), 0, 2 * Math.PI);
        paper.fillStyle = colours.stop;
        paper.strokeStyle = colours.line;
        paper.lineWidth = 6;
        if (now.stops > 0) paper.stroke();
        paper.fill();
      }
    };

    const move = (time: number) => {
      const change = isCalm ? 1 : Math.min(0.1, (time - before) / PART_MS);
      before = time;
      let isMoving = false;
      for (const part of PARTS) {
        const left = goal[part] - now[part];
        if (left === 0) continue;
        isMoving = true;
        // First all rides appear where phones saw them. Only then they move to the road.
        if (part === 'snapped' && left > 0 && now.others < 1) continue;
        if (part === 'stops' && left > 0 && now.line < 1) continue;
        now[part] = left > 0 ? Math.min(1, now[part] + change) : Math.max(0, now[part] - change);
      }
      draw();
      if (isMoving) frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
    const sizes = new ResizeObserver(draw);
    sizes.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
    };
  }, [step, tone]);

  return <canvas ref={canvas} aria-hidden="true" />;
}
