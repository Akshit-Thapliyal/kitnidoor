import { ROADS_URL } from './area.ts';
import type { Answer, Question, Results, Task } from './router.worker.ts';

type Waiting = { resolve: (result: never) => void; reject: (error: Error) => void };
let worker: Worker | null = null;
let questions = 0;
const waiting = new Map<number, Waiting>();

function open(): Worker {
  const started = new Worker(new URL('./router.worker.ts', import.meta.url), { type: 'module' });
  started.onmessage = ({ data }: MessageEvent<Answer>) => {
    const asked = waiting.get(data.id);
    waiting.delete(data.id);
    if ('result' in data) asked?.resolve(data.result as never);
    else asked?.reject(new Error(data.problem));
  };
  started.onerror = () => {
    worker = null;
    for (const { reject } of waiting.values()) reject(new Error('The router stopped'));
    waiting.clear();
  };
  return started;
}

/** Gives a task to the background worker, which knows all roads. */
export function askRoads<T extends Task>(task: T): Promise<Results[T['kind']]> {
  worker ??= open();
  const question: Question = { id: ++questions, url: ROADS_URL, task };
  worker.postMessage(question);
  return new Promise((resolve, reject) => waiting.set(question.id, { resolve, reject }));
}
