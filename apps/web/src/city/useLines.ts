import type { MapName } from '@kitnidoor/map';
import { cityNetworkSchema } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { get } from '../api.ts';
import { linesOf } from './lines.ts';
import roads from './roads-version.json';
import type { TrafficText } from './usualTraffic.ts';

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
  const { data, dataUpdatedAt, isPending, isError, refetch } = isExample ? example : real;
  const lines = useMemo(() => linesOf(data?.routes ?? [], names), [data, names]);
  const traffic = useMemo((): TrafficText | null => {
    // Roads are numbers in one version of the road file. Another version means other roads.
    if (!data || data.traffic.ways.length === 0 || data.traffic.roadsVersion !== roads.version) {
      return null;
    }
    return { key: `${data.isSimulated} ${dataUpdatedAt}`, ways: data.traffic.ways };
  }, [data, dataUpdatedAt]);
  return {
    lines,
    /** Usual slow hours of roads, or null while no ride has shown any. */
    traffic,
    rides: data?.rides ?? 0,
    isExample,
    setIsExample,
    isPending,
    isError,
    retry: () => void refetch(),
  };
}
export type Lines = ReturnType<typeof useLines>;
