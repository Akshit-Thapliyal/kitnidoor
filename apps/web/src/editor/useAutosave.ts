import { routeDraftSchema, type RouteDraft } from '@kitnidoor/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { saveRoute } from '../api.ts';

const WAIT_MS = 1200;

/** Saves the draft shortly after each change, one request at a time. */
export function useAutosave(slug: string, routeId: string, draft: RouteDraft) {
  const current = JSON.stringify(draft);
  const saved = useRef(current);
  const save = useMutation({
    mutationFn: (next: string) => saveRoute(slug, routeId, JSON.parse(next) as RouteDraft),
    onSuccess: (_nothing, next) => {
      saved.current = next;
    },
  });
  const { mutate, mutateAsync, isPending, isError, variables, isSuccess } = save;
  const checked = routeDraftSchema.safeParse(draft);
  const isValid = checked.success;
  const isSaved = isSuccess ? variables === current : saved.current === current;
  // After a failure, wait for a change or for the person, instead of asking again and again.
  const hasFailed = isError && variables === current;

  useEffect(() => {
    if (isSaved || !isValid || isPending || hasFailed) return;
    const timer = setTimeout(() => mutate(current), WAIT_MS);
    return () => clearTimeout(timer);
  }, [current, isSaved, isValid, isPending, hasFailed, mutate]);

  // Leaving the page within the short wait must not lose the last change.
  const unsaved = useRef<string | null>(null);
  useEffect(() => {
    unsaved.current = isSaved || !isValid ? null : current;
  });
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (unsaved.current) {
        saveRoute(slug, routeId, JSON.parse(unsaved.current) as RouteDraft).catch(() => undefined);
      }
    };
  }, [slug, routeId]);

  return {
    isSaved,
    error: hasFailed ? save.error : null,
    problem: checked.error?.issues[0]?.message ?? null,
    saveNow: () => (isSaved ? Promise.resolve() : mutateAsync(current)),
    markDone: () => {
      unsaved.current = null;
    },
  };
}
