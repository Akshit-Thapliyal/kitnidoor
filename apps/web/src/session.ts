import type { Me, OrgMembership } from '@kitnidoor/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { fetchMe } from './api.ts';

const KEY = ['me'];

export const useMe = () => useQuery({ queryKey: KEY, queryFn: fetchMe, staleTime: 60_000 });

/** Use after logging in or out. It drops everything the previous person could see. */
export function useSetMe() {
  const client = useQueryClient();
  return useCallback(
    (me: Me) => {
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== KEY[0] });
      client.setQueryData(KEY, me);
    },
    [client],
  );
}

export const canManage = ({ role }: OrgMembership) => role === 'owner' || role === 'dispatcher';
export const canDrive = (org: OrgMembership) => canManage(org) || org.role === 'driver';
