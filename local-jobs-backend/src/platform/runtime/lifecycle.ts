/**
 * Graceful shutdown for a process that holds several long-lived parts (HTTP server, scheduler, queue, pool).
 */

export interface Stoppable {
  name: string;
  stop(): Promise<void>;
}

interface ShutdownLog {
  info(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export interface ShutdownOptions {
  log: ShutdownLog;
  exit?: (code: number) => void;
  /** Railway sends SIGKILL some seconds after SIGTERM; give up a little before, so the exit is ours and logged. */
  timeoutMs?: number;
}

/**
 * Stops `parts` one after another, in the order given (stop taking work before closing what the work needs). A part
 * that fails is logged and the rest still stop, so the pool always closes. Exits 0 when all stopped, else 1.
 */
export function gracefulShutdown(parts: Stoppable[], { log, exit = code => process.exit(code), timeoutMs = 25_000 }: ShutdownOptions) {
  let stopping = false;
  return (signal: string): void => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'shutting down');
    const deadline = setTimeout(() => {
      log.error({ timeoutMs }, 'shutdown took too long; exiting');
      exit(1);
    }, timeoutMs);
    deadline.unref?.();
    void (async () => {
      let failed = false;
      for (const part of parts) {
        try {
          await part.stop();
        } catch (err) {
          failed = true;
          log.error({ err, part: part.name }, 'shutdown step failed');
        }
      }
      clearTimeout(deadline);
      exit(failed ? 1 : 0);
    })();
  };
}
