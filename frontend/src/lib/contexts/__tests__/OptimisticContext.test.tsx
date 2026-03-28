import React from 'react';
import { render, act, screen, waitFor } from '@testing-library/react';
import { OptimisticProvider, useOptimisticGlobal } from '../OptimisticContext';
import { withRetry } from '@/lib/retry';

// Mock withRetry to speed up tests or control its behavior
jest.mock('@/lib/retry', () => ({
  withRetry: jest.fn((fn) => fn()),
}));

const TestComponent = () => {
  const { optimisticItems, addOptimistic, error, clearError } = useOptimisticGlobal();

  return (
    <div>
      <div data-testid="items-count">{optimisticItems.length}</div>
      <div data-testid="error">{error}</div>
      <button
        onClick={() =>
          addOptimistic(
            'test-id',
            'policy',
            { name: 'Test Policy' },
            async () => true
          )
        }
      >
        Add Optimistic
      </button>
      <button onClick={clearError}>Clear Error</button>
      <ul>
        {optimisticItems.map((item) => (
          <li key={item.id} data-testid={`item-${item.id}`}>
            {item.type}: {item.data.name}
          </li>
        ))}
      </ul>
    </div>
  );
};

describe('OptimisticContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('provides empty optimistic items by default', () => {
    render(
      <OptimisticProvider>
        <TestComponent />
      </OptimisticProvider>
    );

    expect(screen.getByTestId('items-count').textContent).toBe('0');
  });

  it('adds an item optimistically and then removes it after confirmation', async () => {
    let resolvePoll: (value: boolean) => void;
    const pollPromise = new Promise<boolean>((resolve) => {
      resolvePoll = resolve;
    });

    const pollFn = jest.fn(() => pollPromise);

    const Consumer = () => {
      const { optimisticItems, addOptimistic } = useOptimisticGlobal();
      return (
        <div>
          <div data-testid="count">{optimisticItems.length}</div>
          <button onClick={() => addOptimistic('1', 'policy', { name: 'P1' }, pollFn)}>
            Add
          </button>
        </div>
      );
    };

    render(
      <OptimisticProvider>
        <Consumer />
      </OptimisticProvider>
    );

    // Initial state
    expect(screen.getByTestId('count').textContent).toBe('0');

    // Trigger add
    await act(async () => {
      screen.getByText('Add').click();
    });

    // Should be in list immediately
    expect(screen.getByTestId('count').textContent).toBe('1');
    expect(pollFn).toHaveBeenCalledTimes(1);

    // Resolve poll
    await act(async () => {
      resolvePoll!(true);
    });

    // Should be removed from list
    await waitFor(() => {
      expect(screen.getByTestId('count').textContent).toBe('0');
    });
  });

  it('removes item and sets error on polling failure', async () => {
    (withRetry as jest.Mock).mockRejectedValueOnce(new Error('Timeout'));

    render(
      <OptimisticProvider>
        <TestComponent />
      </OptimisticProvider>
    );

    await act(async () => {
      screen.getByText('Add Optimistic').click();
    });

    // Should be added then removed
    await waitFor(() => {
      expect(screen.getByTestId('items-count').textContent).toBe('0');
    });

    // Error should be set
    expect(screen.getByTestId('error').textContent).toContain('Confirmation timed out');
  });

  it('clears error', async () => {
    (withRetry as jest.Mock).mockRejectedValueOnce(new Error('Timeout'));

    render(
      <OptimisticProvider>
        <TestComponent />
      </OptimisticProvider>
    );

    await act(async () => {
      screen.getByText('Add Optimistic').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('error').textContent).not.toBe('');
    });

    await act(async () => {
      screen.getByText('Clear Error').click();
    });

    expect(screen.getByTestId('error').textContent).toBe('');
  });
});
