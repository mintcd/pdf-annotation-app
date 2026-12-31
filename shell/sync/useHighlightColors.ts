'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useDatabase, useLiveQuery, useSyncStatus } from '../../lib/sync.ts';
import {
  INITIAL_HIGHLIGHT_COLORS,
  type HighlightColor,
} from '../../core/domain/highlightColors.ts';
import { highlightColorFromRow } from '../../core/domain/records.ts';
import { seedDefaultHighlightColors } from './syncWrites.ts';

export function useHighlightColors(): {
  readonly data: readonly HighlightColor[];
  readonly loading: boolean;
  readonly error: string | undefined;
} {
  const db = useDatabase();
  const { ready, status } = useSyncStatus();
  const query = useLiveQuery((q) => q.from('HighlightColor').select());
  const seedingRef = useRef(false);

  const colors = useMemo(
    () => query.rows.map(highlightColorFromRow),
    [query.rows],
  );

  useEffect(() => {
    if (
      !ready
      || status.state === 'syncing'
      || query.status !== 'ready'
      || !query.complete
      || query.rows.length > 0
      || seedingRef.current
    ) {
      return;
    }

    seedingRef.current = true;
    void seedDefaultHighlightColors(db)
      .catch((error: unknown) => {
        console.warn('Failed to seed highlight colors', error);
      })
      .finally(() => {
        seedingRef.current = false;
      });
  }, [db, query.complete, query.rows.length, query.status, ready, status.state]);

  return {
    data: colors.length > 0 ? colors : INITIAL_HIGHLIGHT_COLORS,
    loading: query.status === 'loading',
    error: query.error?.message,
  };
}
