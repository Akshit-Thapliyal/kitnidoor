import type { Point } from '@kitnidoor/map';
import type { Mode, NoRoute, Route } from '@kitnidoor/routing';
import { useQuery } from '@tanstack/react-query';
import { ROADS_URL } from './area.ts';
import type { Answer, Question } from './router.worker.ts';

type Waiting = { resolve: (result: Route[] | NoRoute) => void; reject: (error: Error) => void };
let worker: Worker | null = null;
let questions = 0;
const waiting = new Map<number, Waiting>();

function ask(from: Point, to: Point, by: Mode): Promise<Route[] | NoRoute> {
  if (!worker) {
    worker = new Worker(new URL('./router.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const asked = waiting.get(data.id);
      waiting.delete(data.id);
      if ('result' in data) asked?.resolve(data.result);
      else asked?.reject(new Error(data.problem));
    };
    worker.onerror = () => {
      worker = null;
      for (const { reject } of waiting.values()) reject(new Error('The router stopped'));
      waiting.clear();
    };
  }
  const question: Question = { id: ++questions, url: ROADS_URL, from, to, by };
  worker.postMessage(question);
  return new Promise((resolve, reject) => waiting.set(question.id, { resolve, reject }));
}

/** The ways between two places. Asked again only when a place or the vehicle changes. */
export function useRoutes(from: Point | null, to: Point | null, by: Mode) {
  return useQuery({
    queryKey: ['ways', from, to, by],
    queryFn: () => (from && to ? ask(from, to, by) : []),
    enabled: from !== null && to !== null,
    staleTime: Infinity,
    retry: 1,
  });
}
