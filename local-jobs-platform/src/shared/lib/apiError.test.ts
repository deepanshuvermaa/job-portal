import { describe, expect, it } from 'vitest';
import { AxiosError, AxiosHeaders } from 'axios';
import { apiErrorMessage, apiFieldErrors, getApiErrorCode, isConnectionError, OfflineError, wasErrorTold } from './apiError';
import { getTranslation } from '../../utils/translations';

const httpError = (status: number, body: unknown) =>
  new AxiosError('fail', 'ERR', undefined, undefined, {
    status,
    data: body,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('getApiErrorCode', () => {
  it('prefers the contract code from the body', () => {
    expect(getApiErrorCode(httpError(400, { code: 'ALREADY_APPLIED' }))).toBe('ALREADY_APPLIED');
  });
  it('falls back to the HTTP status when there is no code', () => {
    expect(getApiErrorCode(httpError(402, { error: 'Insufficient interview credits' }))).toBe('INSUFFICIENT_CREDITS');
    expect(getApiErrorCode(httpError(503, {}))).toBe('INTERNAL');
  });
  it('treats a request without a response as a network failure', () => {
    expect(getApiErrorCode(new AxiosError('Network Error', 'ERR_NETWORK'))).toBe('NETWORK');
  });
});

describe('apiErrorMessage', () => {
  it('never shows the raw server text', () => {
    const t = (key: string) => getTranslation('hi', key);
    const message = apiErrorMessage(httpError(500, { error: 'duplicate key value violates unique constraint' }), t);
    expect(message).not.toMatch(/duplicate key/);
    expect(message).toBe(getTranslation('hi', 'apiErrors.INTERNAL'));
  });
});

describe('apiFieldErrors', () => {
  it('returns the fields a validation error names', () => {
    const error = httpError(400, { code: 'VALIDATION_ERROR', errors: [{ path: 'gst_number', message: 'Enter a valid GSTIN' }, { nope: 1 }] });
    expect(apiFieldErrors(error)).toEqual([{ path: 'gst_number', message: 'Enter a valid GSTIN' }]);
  });
  it('is empty when there are none', () => {
    expect(apiFieldErrors(httpError(500, {}))).toEqual([]);
    expect(apiFieldErrors(new Error('x'))).toEqual([]);
  });
});

describe('offline failures (E-13, A-14)', () => {
  const t = (key: string) => getTranslation('en', key);

  it('gives the offline error its own code and the offline message, not "something went wrong"', () => {
    const error = new OfflineError();
    expect(getApiErrorCode(error)).toBe('OFFLINE');
    expect(apiErrorMessage(error, t)).toBe("You're offline. Check your internet and try again.");
  });

  it('words a request with no response the same way, in Hindi too', () => {
    const error = new AxiosError('Network Error', 'ERR_NETWORK');
    expect(apiErrorMessage(error, t)).toBe("You're offline. Check your internet and try again.");
    expect(apiErrorMessage(error, (key) => getTranslation('hi', key))).toContain('इंटरनेट');
  });

  it('tells connection failures from server answers', () => {
    expect(isConnectionError(new OfflineError())).toBe(true);
    expect(isConnectionError(new AxiosError('Network Error', 'ERR_NETWORK'))).toBe(true);
    expect(isConnectionError(httpError(500, {}))).toBe(false);
  });

  it('remembers which errors the user was already told about', () => {
    const error = new OfflineError();
    expect(wasErrorTold(error)).toBe(false);
    apiErrorMessage(error, t);
    expect(wasErrorTold(error)).toBe(true);
  });
});
