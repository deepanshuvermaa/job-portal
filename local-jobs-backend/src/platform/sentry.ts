/**
 * Optional error reporting. Enabled only when SENTRY_DSN is set; otherwise every call is a no-op.
 */
import * as Sentry from '@sentry/node';
import { config } from './config';
import { maskPii } from './logger';

let enabled = false;

/** Headers that carry credentials or a payment signature. */
const DROPPED_HEADERS = new Set(['authorization', 'cookie', 'x-razorpay-signature', 'x-api-key']);

/**
 * What leaves the process for Sentry. Request bodies (Firebase tokens, phones, profile fields), cookies and query
 * strings are dropped; credential headers are removed; numbers in messages are masked as in the logs.
 */
export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const request = event.request;
  if (request) {
    delete request.data;
    delete request.cookies;
    delete request.query_string;
    if (request.url) request.url = request.url.split('?')[0];
    if (request.headers) {
      request.headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !DROPPED_HEADERS.has(name.toLowerCase())));
    }
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.message) event.message = maskPii(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = maskPii(exception.value);
  }
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = maskPii(crumb.message);
    if (typeof crumb.data?.url === 'string') crumb.data.url = maskPii(crumb.data.url.split('?')[0]);
  }
  return event;
}

export function initSentry(): void {
  if (!config.SENTRY_DSN || enabled) return;
  Sentry.init({ dsn: config.SENTRY_DSN, environment: config.NODE_ENV, beforeSend: scrubEvent });
  enabled = true;
}

export function reportError(err: unknown, requestId?: string): void {
  if (!enabled) return;
  Sentry.captureException(err, requestId ? { tags: { request_id: requestId } } : undefined);
}
