/**
 * The only file that imports the Sentry SDK. Static named imports let the bundler keep just what is
 * used; errorReporting.ts loads this file lazily, so none of it reaches the entry chunk.
 */
import { captureException, init, type BrowserOptions } from '@sentry/browser';

export type Report = (error: unknown, tags?: Record<string, string>) => void;

export function startSentry(options: BrowserOptions): Report {
  init(options);
  return (error, tags) => {
    captureException(error, tags ? { tags } : undefined);
  };
}
