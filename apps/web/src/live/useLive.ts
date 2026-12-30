import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import { get } from '../api.ts';
import { POLL_INTERVAL_MS } from '../config.ts';

const FIRST_RETRY_MS = 1000;
const LAST_RETRY_MS = 30_000;
/** Also asked while connected, because a phone can lose a connection without noticing. */
const SAFETY_INTERVAL_MS = 60_000;

export type Live<T> = UseQueryResult<T> & { isConnected: boolean };

/**
 * The current state at this address, kept up to date over a WebSocket. If that does not work, for
 * example behind a strict company proxy, the same address is asked every few seconds instead.
 */
export function useLive<T>(address: string, schema: z.ZodType<T>): Live<T> {
  const client = useQueryClient();
  const [isConnected, setIsConnected] = useState(false);
  const schemaRef = useRef(schema);
  const query = useQuery({
    queryKey: ['live', address],
    queryFn: () => get(schemaRef.current, address),
    refetchInterval: isConnected ? SAFETY_INTERVAL_MS : POLL_INTERVAL_MS,
  });

  useEffect(() => {
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = FIRST_RETRY_MS;
    let isOver = false;

    const connect = () => {
      clearTimeout(timer);
      const opened = new WebSocket(address);
      socket = opened;
      opened.addEventListener('message', ({ data }) => {
        const state = schemaRef.current.safeParse(JSON.parse(String(data)));
        if (isOver || !state.success) return;
        retryMs = FIRST_RETRY_MS;
        setIsConnected(true);
        client.setQueryData(['live', address], state.data);
      });
      opened.addEventListener('close', () => {
        if (isOver || socket !== opened) return;
        setIsConnected(false);
        // Says whether access was removed or only the connection was lost.
        void client.invalidateQueries({ queryKey: ['live', address] });
        // A random part keeps a thousand phones from all coming back in the same second.
        timer = setTimeout(connect, retryMs * (0.5 + Math.random()));
        retryMs = Math.min(LAST_RETRY_MS, retryMs * 2);
      });
    };
    const wakeUp = () => {
      const isClosed = socket?.readyState !== WebSocket.OPEN;
      if (document.visibilityState === 'visible' && isClosed) {
        retryMs = FIRST_RETRY_MS;
        connect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', wakeUp);
    window.addEventListener('online', wakeUp);
    return () => {
      isOver = true;
      clearTimeout(timer);
      socket?.close();
      setIsConnected(false);
      document.removeEventListener('visibilitychange', wakeUp);
      window.removeEventListener('online', wakeUp);
    };
  }, [address, client]);

  return { ...query, isConnected };
}
