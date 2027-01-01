import type { Answer, Part, Request } from './worker.ts';

const LOADS_AT_ONCE = 10;
const MOST_ATTEMPTS = 4;

/**
 * Keeps a list of what the reader needs now, most important first. What is no longer needed is
 * dropped from the list before it was loaded, so a quick flight does not load the whole way.
 */
export class Loader {
  readonly #workers: Worker[];
  readonly #onPart: (key: string, part: Part) => void;
  readonly #onProblem: (key: string, message: string) => void;
  readonly #running = new Map<string, Request>();
  readonly #failures = new Map<string, { count: number; again: number }>();
  #waiting: Request[] = [];
  #next = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    onPart: (key: string, part: Part) => void,
    onProblem: (key: string, message: string) => void,
  ) {
    this.#onPart = onPart;
    this.#onProblem = onProblem;
    this.#workers = [0, 1].map(() => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => this.#receive(data));
      worker.addEventListener('error', () => onProblem('', 'A helper of the map could not start'));
      return worker;
    });
  }

  get isResting(): boolean {
    return this.#running.size === 0 && this.#waiting.length === 0;
  }

  want(requests: Request[]): void {
    this.#waiting = requests.filter(({ key }) => !this.#running.has(key));
    this.#start();
  }

  stop(): void {
    clearTimeout(this.#timer);
    for (const worker of this.#workers) worker.terminate();
  }

  #start(): void {
    const now = performance.now();
    while (this.#running.size < LOADS_AT_ONCE) {
      const index = this.#waiting.findIndex(({ key }) => {
        const failure = this.#failures.get(key);
        return !failure || (failure.count < MOST_ATTEMPTS && failure.again <= now);
      });
      const [request] = index < 0 ? [] : this.#waiting.splice(index, 1);
      if (!request) return;
      this.#running.set(request.key, request);
      this.#workers[this.#next++ % this.#workers.length]?.postMessage(request);
    }
  }

  #receive(answer: Answer): void {
    const request = this.#running.get(answer.key);
    this.#running.delete(answer.key);
    if ('part' in answer) {
      this.#failures.delete(answer.key);
      this.#onPart(answer.key, answer.part);
    } else {
      const count = (this.#failures.get(answer.key)?.count ?? 0) + 1;
      const waitMs = 500 * 2 ** count;
      this.#failures.set(answer.key, { count, again: performance.now() + waitMs });
      if (request) this.#waiting.push(request);
      this.#timer = setTimeout(() => this.#start(), waitMs + 20);
      if (count >= MOST_ATTEMPTS) {
        this.#onProblem(answer.key, answer.problem);
      }
    }
    this.#start();
  }
}
