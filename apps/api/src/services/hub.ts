import type { WebSocket } from 'ws';

/** Changes that arrive close together are sent as one message. */
const COLLECT_MS = 250;
const HEARTBEAT_MS = 25_000;
/** Access is checked again after this many heartbeats, in case a login has ended. */
const BEATS_PER_CHECK = 4;
/** A reader this far behind is on a dead or very slow line. It reconnects and starts fresh. */
const MAX_WAITING_BYTES = 512 * 1024;
const MAX_SOCKETS = 2000;
/** High, because a whole school can share one address on its Wi-Fi or mobile network. */
const MAX_SOCKETS_PER_ADDRESS = 1000;

export interface Watcher {
  orgId: string;
  /** The route being watched, or null for the whole workspace. */
  lineId: string | null;
  address: string;
  /** Asked again after changes to members, and every few heartbeats. */
  isAllowed: () => Promise<boolean>;
  /** The complete current state. */
  read: () => Promise<object>;
}

interface Entry {
  socket: WebSocket;
  watcher: Watcher;
  isAlive: boolean;
}

/**
 * Knows who is watching what, and sends them the complete state after each change. This lives in
 * the memory of one server. With two servers, a change on one would not reach watchers on the
 * other without a shared channel, such as PostgreSQL's LISTEN and NOTIFY.
 */
export class LiveHub {
  readonly #entries = new Set<Entry>();
  readonly #changed = new Set<string>();
  readonly #onError: (error: unknown) => void;
  readonly #heartbeat: NodeJS.Timeout;
  #timer: NodeJS.Timeout | null = null;
  #beats = 0;

  constructor(onError: (error: unknown) => void) {
    this.#onError = onError;
    this.#heartbeat = setInterval(() => this.#beat(), HEARTBEAT_MS);
    this.#heartbeat.unref();
  }

  watch(socket: WebSocket, watcher: Watcher): void {
    const fromAddress = [...this.#entries].filter((e) => e.watcher.address === watcher.address);
    if (this.#entries.size >= MAX_SOCKETS || fromAddress.length >= MAX_SOCKETS_PER_ADDRESS) {
      socket.close(1013, 'Too many connections');
      return;
    }
    const entry: Entry = { socket, watcher, isAlive: true };
    this.#entries.add(entry);
    socket.on('pong', () => {
      entry.isAlive = true;
    });
    // Watchers only listen. A message from one is a mistake or an attack.
    socket.on('message', () => socket.close(1008, 'This connection is read-only'));
    socket.on('close', () => this.#entries.delete(entry));
    socket.on('error', () => socket.terminate());
    void this.#send([entry]);
  }

  /** Something about this route changed. */
  publish(orgId: string, lineId: string): void {
    this.#changed.add(`${orgId}/${lineId}`);
    this.#timer ??= setTimeout(() => {
      this.#timer = null;
      this.#flush();
    }, COLLECT_MS);
  }

  /** Someone's access may have changed. Whoever lost it is disconnected at once. */
  async recheck(orgId: string): Promise<void> {
    await this.#dropForbidden([...this.#entries].filter((e) => e.watcher.orgId === orgId));
  }

  close(): void {
    clearInterval(this.#heartbeat);
    if (this.#timer) clearTimeout(this.#timer);
    for (const { socket } of this.#entries) socket.close(1001, 'The server is restarting');
  }

  #flush(): void {
    const changed = [...this.#changed].map((key) => key.split('/'));
    this.#changed.clear();
    // Watchers of the same thing get the same message, so it is worked out once.
    const groups = Map.groupBy(
      [...this.#entries].filter(({ watcher }) =>
        changed.some(
          ([orgId, lineId]) =>
            watcher.orgId === orgId && (watcher.lineId === null || watcher.lineId === lineId),
        ),
      ),
      ({ watcher }) => `${watcher.orgId}/${watcher.lineId ?? ''}`,
    );
    for (const entries of groups.values()) void this.#send(entries);
  }

  async #send(entries: Entry[]): Promise<void> {
    try {
      const message = JSON.stringify(await entries[0]?.watcher.read());
      for (const { socket } of entries) {
        if (socket.readyState !== socket.OPEN) continue;
        if (socket.bufferedAmount > MAX_WAITING_BYTES) socket.terminate();
        else socket.send(message);
      }
    } catch (error) {
      this.#onError(error);
      // They reconnect, and get a proper answer if the problem is over.
      for (const { socket } of entries) socket.close(1011, 'Could not read the live state');
    }
  }

  async #dropForbidden(entries: Entry[]): Promise<void> {
    await Promise.all(
      entries.map(async ({ socket, watcher }) => {
        try {
          if (!(await watcher.isAllowed())) socket.close(1008, 'Access was removed');
        } catch (error) {
          this.#onError(error);
        }
      }),
    );
  }

  #beat(): void {
    for (const entry of this.#entries) {
      if (!entry.isAlive) entry.socket.terminate();
      entry.isAlive = false;
      entry.socket.ping();
    }
    this.#beats += 1;
    if (this.#beats % BEATS_PER_CHECK === 0) void this.#dropForbidden([...this.#entries]);
  }
}
