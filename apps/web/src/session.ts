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

/** Where this person does their work in a workspace. */
export const startPage = (org: OrgMembership) => {
  if (canManage(org) || org.role === 'viewer') return `/w/${org.slug}`;
  return org.role === 'driver' ? `/w/${org.slug}/drive` : `/r/${org.slug}`;
};

/** The page of the workspace that was just created or joined. */
export function newWorkspacePage(before: Me | undefined, after: Me): string {
  const known = new Set(before?.orgs.map((org) => org.slug));
  const added = after.orgs.find((org) => !known.has(org.slug));
  return added ? startPage(added) : '/workspaces';
}
