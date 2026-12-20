import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { maskPii, REDACT_PATHS, serializeError, serviceFor } from './logger';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  return { log: pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, stream), lines };
}

describe('log redaction', () => {
  it('hides phone numbers, tokens and authorization headers at any of the first three levels', () => {
    const { log, lines } = capture();
    log.info(
      {
        phone: '9876543210',
        firebaseToken: 'fb-token-value',
        req: { headers: { authorization: 'Bearer access-token-value' } },
        user: { phone: '9123456789', contact_phone: '9000000000', refreshToken: 'refresh-value' },
        body: { nested: { token: 'nested-token-value', aadhaar_number: '234567890124' } },
      },
      'request',
    );
    const output = lines.join('');
    for (const secret of ['9876543210', 'fb-token-value', 'access-token-value', '9123456789', '9000000000', 'refresh-value', 'nested-token-value', '234567890124']) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[redacted]');
  });

  it('keeps non-sensitive fields', () => {
    const { log, lines } = capture();
    log.info({ jobId: 'job-1', status: 'open' }, 'job');
    expect(lines.join('')).toContain('job-1');
  });
});

describe('error serialization', () => {
  it('drops pg fields that quote row values and masks phone and Aadhaar-shaped numbers', () => {
    const err = Object.assign(new Error('insert failed for 9876543210'), {
      code: '23514',
      detail: 'Failing row contains (user-1, 9876543210, Ravi, 12 Main Road)',
      where: 'SQL statement "update ..."',
      table: 'users',
    });
    const out = serializeError(err);
    expect(out).toMatchObject({ type: 'Error', message: 'insert failed for [phone]', code: '23514', table: 'users' });
    expect(out).not.toHaveProperty('detail');
    expect(out).not.toHaveProperty('where');
    expect(JSON.stringify(out)).not.toContain('9876543210');
  });

  it('is the serializer the shared logger uses for err', () => {
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _e, done) { lines.push(String(chunk)); done(); } });
    const log = pino({ serializers: { err: serializeError } }, stream);
    log.error({ err: Object.assign(new Error('x'), { detail: 'Key (phone)=(9876543210) already exists.' }) }, 'failed');
    expect(lines.join('')).not.toContain('9876543210');
  });
});

describe('maskPii', () => {
  it.each([
    ['9876543210', '[phone]'],
    ['+91 9876543210', '[phone]'],
    ['919876543210', '[number]'],
    ['09876543210', '[phone]'],
    ['2345 6789 0124', '[number]'],
    ['234567890124', '[number]'],
  ])('masks %s', (input, expected) => {
    expect(maskPii(`n=${input}.`)).toBe(`n=${expected}.`);
  });

  it.each(['1797703046157', 'order 12345', '5876543210', 'user-worker-1'])('leaves %s alone', input => {
    expect(maskPii(input)).toBe(input);
  });
});

describe('service name', () => {
  it.each([
    ['/app/dist/worker.js', 'worker'],
    ['/repo/src/worker.ts', 'worker'],
    ['/app/dist/server.js', 'api'],
    ['/repo/node_modules/vitest/vitest.mjs', 'api'],
    ['/app/dist/workers.js', 'api'],
    [undefined, 'api'],
  ])('names %s as %s', (entrypoint, expected) => {
    expect(serviceFor(entrypoint)).toBe(expected);
  });
});
