/**
 * M6: Railway sends SIGTERM and expects the process to stop.
 *
 * A long-lived server-sent-events answer keeps `server.close()` waiting, so the
 * old ten-second guard ended a normal deploy with `exit(1)`. The sequence is now:
 *
 * 1. stop taking new work and close idle keep-alive sockets at once;
 * 2. give active requests a grace period;
 * 3. after the grace period, end the connections that are still open;
 * 4. close the database pool, then exit 0.
 *
 * A second signal still exits at once with code 1, because that is an operator
 * asking for an immediate stop. A genuine close failure also exits 1.
 */
export type ClosableServer = {
  close: (callback: (error?: Error) => void) => void;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
};

export type ShutdownOptions = {
  server: ClosableServer;
  closeDatabase: () => Promise<void>;
  exit: (code: number) => void;
  log?: (message: string) => void;
  warn?: (message: string) => void;
  graceMs?: number;
};

export const DEFAULT_SHUTDOWN_GRACE_MS = 10_000;

export function createShutdownHandler(options: ShutdownOptions): (signal: string) => void {
  const log = options.log ?? ((message: string) => console.log(message));
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const graceMs = options.graceMs ?? DEFAULT_SHUTDOWN_GRACE_MS;
  let shuttingDown = false;

  return (signal: string) => {
    if (shuttingDown) {
      warn(`[api] second ${signal}, exiting now`);
      options.exit(1);
      return;
    }
    shuttingDown = true;
    log(`[api] ${signal} received, finishing open requests`);

    // Keep-alive sockets hold the close open without doing any work.
    options.server.closeIdleConnections?.();

    const timer = setTimeout(() => {
      warn(`[api] shutdown took longer than ${graceMs}ms, closing open connections`);
      options.server.closeAllConnections?.();
    }, graceMs);
    timer.unref?.();

    options.server.close((error) => {
      clearTimeout(timer);
      if (error) {
        warn(`[api] server close failed: ${error.message}`);
        options.exit(1);
        return;
      }
      options
        .closeDatabase()
        .then(() => {
          log("[api] stopped");
          options.exit(0);
        })
        .catch((databaseError: unknown) => {
          const message = databaseError instanceof Error ? databaseError.message : String(databaseError);
          warn(`[api] database close failed: ${message}`);
          options.exit(1);
        });
    });
  };
}
