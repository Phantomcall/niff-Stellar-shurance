'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { withRetry } from '@/lib/retry';

/**
 * Options for optimistic update polling.
 */
export interface OptimisticOptions {
  /** Maximum number of polling attempts. */
  maxAttempts?: number;
  /** Base delay in ms for exponential backoff. */
  baseMs?: number;
  /** Maximum delay in ms. */
  maxMs?: number;
  /** Timeout in ms before rolling back. */
  timeoutMs?: number;
  /** Callback on successful confirmation. */
  onConfirmed?: () => void;
  /** Callback on rollback (failure/timeout). */
  onRollback?: (error: unknown) => void;
}

/**
 * A generic hook to manage optimistic UI updates and backend polling.
 */
export function useOptimistic<T extends { id: string }>(
  initialItems: T[] = [],
) {
  const [optimisticItems, setOptimisticItems] = useState<T[]>(initialItems);
  const [error, setError] = useState<string | null>(null);

  // Keep track of active pollers to prevent leaks/conflicts on unmount
  const activePollers = useRef<Set<string>>(new Set());

  const addOptimistic = useCallback(
    async (
      item: T,
      pollFn: () => Promise<boolean>,
      options: OptimisticOptions = {},
    ) => {
      const {
        maxAttempts = 10,
        baseMs = 1000,
        maxMs = 30000,
        onConfirmed,
        onRollback,
      } = options;

      // 1. Add item to optimistic list immediately
      setOptimisticItems((prev) => [...prev, item]);
      activePollers.current.add(item.id);

      try {
        // 2. Poll for confirmation with exponential backoff
        await withRetry(
          async () => {
            const confirmed = await pollFn();
            if (!confirmed) {
              throw new Error('Not yet confirmed');
            }
            return true;
          },
          {
            maxAttempts,
            baseMs,
            maxMs,
            onRetry: (attempt) => {
              console.log(`Polling for confirmation of ${item.id}, attempt ${attempt}...`);
            },
          },
        );

        // 3. On success, remove from optimistic list (real data should be rehydrated from server)
        setOptimisticItems((prev) => prev.filter((i) => i.id !== item.id));
        onConfirmed?.();
      } catch (err) {
        // 4. On failure/timeout, rollback and show error
        setOptimisticItems((prev) => prev.filter((i) => i.id !== item.id));
        setError(`Confirmation timed out for ${item.id}. Transaction may still be processing.`);
        onRollback?.(err);
      } finally {
        activePollers.current.delete(item.id);
      }
    },
    [],
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    optimisticItems,
    addOptimistic,
    error,
    clearError,
  };
}
