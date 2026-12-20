import { useCallback, useEffect, useState } from 'react';

/** A seconds countdown. `start(n)` restarts it; `secondsLeft` hits 0 when done. */
export function useCountdown() {
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const id = window.setTimeout(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [secondsLeft]);

  const start = useCallback((seconds: number) => setSecondsLeft(seconds), []);
  const reset = useCallback(() => setSecondsLeft(0), []);

  return { secondsLeft, start, reset };
}
