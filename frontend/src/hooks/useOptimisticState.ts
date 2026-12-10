import { useCallback, useEffect, useState, useTransition } from "react";

/**
 * React 18-safe optimistic state hook paired with useTransition and automatic rollback on failure.
 */
export function useOptimisticState<T>(
  committedValue: T
): [T, boolean, (optimisticNext: T, asyncAction: () => Promise<void>) => void] {
  const [optimisticValue, setOptimisticValue] = useState<T>(committedValue);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setOptimisticValue(committedValue);
  }, [committedValue]);

  const applyOptimistic = useCallback(
    (optimisticNext: T, asyncAction: () => Promise<void>) => {
      const rollbackSnapshot = optimisticValue;
      startTransition(() => {
        setOptimisticValue(optimisticNext);
      });
      asyncAction().catch(() => {
        setOptimisticValue(rollbackSnapshot);
      });
    },
    [optimisticValue]
  );

  return [optimisticValue, isPending, applyOptimistic];
}
