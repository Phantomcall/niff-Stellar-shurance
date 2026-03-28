'use client';

import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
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
  /** Callback on successful confirmation. */
  onConfirmed?: () => void;
  /** Callback on rollback (failure/timeout). */
  onRollback?: (error: unknown) => void;
}

interface OptimisticItem {
  id: string;
  type: 'policy' | 'claim' | 'vote';
  data: any;
}

interface OptimisticContextType {
  optimisticItems: OptimisticItem[];
  addOptimistic: (
    id: string,
    type: 'policy' | 'claim' | 'vote',
    data: any,
    pollFn: () => Promise<boolean>,
    options?: OptimisticOptions
  ) => Promise<void>;
  error: string | null;
  clearError: () => void;
}

const OptimisticContext = createContext<OptimisticContextType | undefined>(undefined);

export function OptimisticProvider({ children }: { children: React.ReactNode }) {
  const [optimisticItems, setOptimisticItems] = useState<OptimisticItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Keep track of active pollers to prevent leaks/conflicts on unmount
  const activePollers = useRef<Set<string>>(new Set());

  const addOptimistic = useCallback(
    async (
      id: string,
      type: 'policy' | 'claim' | 'vote',
      data: any,
      pollFn: () => Promise<boolean>,
      options: OptimisticOptions = {}
    ) => {
      const {
        maxAttempts = 12, // ~1 min with 5s base
        baseMs = 5000,
        maxMs = 30000,
        onConfirmed,
        onRollback,
      } = options;

      // 1. Add item to optimistic list immediately
      const item: OptimisticItem = { id, type, data };
      setOptimisticItems((prev) => [...prev, item]);
      activePollers.current.add(id);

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
              console.log(`Polling for confirmation of ${type} ${id}, attempt ${attempt}...`);
            },
          }
        );

        // 3. On success, remove from optimistic list
        setOptimisticItems((prev) => prev.filter((i) => i.id !== id));
        onConfirmed?.();
      } catch (err) {
        // 4. On failure/timeout, rollback and show error
        setOptimisticItems((prev) => prev.filter((i) => i.id !== id));
        setError(`Confirmation timed out for ${type} ${id}. Transaction may still be processing.`);
        onRollback?.(err);
      } finally {
        activePollers.current.delete(id);
      }
    },
    []
  );

  const clearError = useCallback(() => setError(null), []);

  return (
    <OptimisticContext.Provider value={{ optimisticItems, addOptimistic, error, clearError }}>
      {children}
    </OptimisticContext.Provider>
  );
}

export function useOptimisticGlobal() {
  const context = useContext(OptimisticContext);
  if (context === undefined) {
    throw new Error('useOptimisticGlobal must be used within an OptimisticProvider');
  }
  return context;
}
