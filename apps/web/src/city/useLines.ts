import type { MapName } from '@kitnidoor/map';
import { cityNetworkSchema } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { get } from '../api.ts';
import { linesOf } from './lines.ts';

/**
 * The buses and Vikrams that rides have shown so far. While there are none, the reader can look at
 * an invented example. It never appears by itself, and is always marked.
 */
export function useLines(isWanted: boolean, names: readonly MapName[]) {
  const [isExample, setIsExample] = useState(false);
  const real = useQuery({
    queryKey: ['city-network'],
    queryFn: () => get(cityNetworkSchema, '/api/city/network'),
    enabled: isWanted,
    staleTime: 60_000,
  });
  const example = useQuery({
    queryKey: ['city-example'],
    queryFn: async () => cityNetworkSchema.parse((await import('./example-network.json')).default),
    enabled: isWanted && isExample,
    staleTime: Infinity,
  });
  const { data, isPending, isError, refetch } = isExample ? example : real;
  const lines = useMemo(() => linesOf(data?.routes ?? [], names), [data, names]);
  return {
    lines,
    rides: data?.rides ?? 0,
    isExample,
    setIsExample,
    isPending,
    isError,
    retry: () => void refetch(),
  };
}
export type Lines = ReturnType<typeof useLines>;
