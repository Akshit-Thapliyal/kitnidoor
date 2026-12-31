import { DETAIL_M, type MapMark, type MapPath } from '@kitnidoor/map';
import type { MapView } from '@kitnidoor/map/view';
import type { Coordinates } from '@kitnidoor/shared';
import { createContext, useContext, useEffect, type RefObject } from 'react';
import { projection } from '../city/area.ts';

/** What a page puts on the map behind it. */
export interface Scene {
  paths: MapPath[];
  marks: MapMark[];
  /** The place that stands out, such as the reader's own stop. */
  pin: Coordinates | null;
  /** The map flies to these places whenever they change. */
  fit: Coordinates[];
}
export const NOTHING: Scene = { paths: [], marks: [], pin: null, fit: [] };

/** What a page does when the map is touched. */
export interface Answers {
  /** Any place. Returns true if that was the answer. */
  onTap?: (at: Coordinates | null, px: number, py: number) => boolean;
  /** A path of the scene. */
  onPath?: (id: string) => void;
}
export interface StageControls {
  map: RefObject<MapView | null>;
  isReady: boolean;
  /** Where page elements that stand on the map are put. */
  pins: HTMLElement | null;
  show: (scene: Scene) => void;
  /** Calls this whenever the picture moves. Returns a function that ends it. */
  onMove: (listener: () => void) => () => void;
  answers: RefObject<Answers>;
  isTall: boolean;
  setIsTall: (isTall: boolean) => void;
}
export const StageContext = createContext<StageControls | null>(null);
export function useStage(): StageControls {
  const stage = useContext(StageContext);
  if (!stage) throw new Error('This page needs a MapStage around it');
  return stage;
}

/** Shows a scene for as long as the page is open. Keep the scene in a memo. */
export function useScene(scene: Scene): void {
  const { show } = useStage();
  useEffect(() => show(scene), [show, scene]);
  useEffect(() => () => show(NOTHING), [show]);
}

/** Answers touches of the map. */
export function useMapAnswers(wanted: Answers): void {
  const { answers } = useStage();
  useEffect(() => {
    answers.current = wanted;
    return () => {
      answers.current = {};
    };
  });
}

export const inMetres = (places: readonly Coordinates[]) =>
  places.map(([lng, lat]) => projection.toMetres(lng, lat));

/** Beyond this our map has hills but no streets. */
export function isOnMap([lng, lat]: Coordinates): boolean {
  const [x, y] = projection.toMetres(lng, lat);
  return Math.max(Math.abs(x), Math.abs(y)) < DETAIL_M / 2;
}
