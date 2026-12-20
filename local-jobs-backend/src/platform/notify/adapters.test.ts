import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fcmNotifier, type PushSender } from './fcm.notifier';
import { msg91Notifier } from './sms.notifier';
import { NotifyError, type Recipient, type RenderedMessage } from './types';
import { whatsappNotifier } from './whatsapp.notifier';

interface Seen {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: unknown;
}

let server: http.Server;
let base: string;
let seen: Seen[];
let status: number;

beforeEach(async () => {
  seen = [];
  status = 200;
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => (raw += chunk));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(raw) });
      res.writeHead(status, { 'content-type': 'application/json' }).end('{"secret":"echoed"}');
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise<void>(resolve => server.close(() => resolve())));

const to: Recipient = { userId: 'u1', phone: '9000000001', language: 'hi', pushTokens: ['tok-a', 'tok-b'] };
const message: RenderedMessage = {
  template: 'hired',
  title: 'नौकरी पक्की हुई',
  body: 'शुभकामनाएँ',
  link: '/worker/applications',
  whatsapp: { name: 'lj_hired', variables: ['Driver'] },
};

describe('whatsapp-cloud adapter', () => {
  const adapter = () => whatsappNotifier({ token: 'wa-token', phoneId: '555', apiBase: base });

  it('posts a template message with ordered variables in the user’s language', async () => {
    await adapter().send(to, message);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/555/messages' });
    expect(seen[0]?.headers.authorization).toBe('Bearer wa-token');
    expect(seen[0]?.body).toEqual({
      messaging_product: 'whatsapp',
      to: '919000000001',
      type: 'template',
      template: { name: 'lj_hired', language: { code: 'hi' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Driver' }] }] },
    });
  });

  it('throws without echoing the provider body when WhatsApp refuses', async () => {
    status = 400;
    const error = await adapter().send(to, message).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotifyError);
    expect((error as Error).message).toBe('whatsapp: provider answered 400');
  });

  it('refuses a template with no WhatsApp message and sends nothing', async () => {
    await expect(adapter().send(to, { ...message, whatsapp: null })).rejects.toThrow(/no WhatsApp message/);
    expect(seen).toHaveLength(0);
  });

  it('reports an unreachable provider as a failure', async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await expect(adapter().send(to, message)).rejects.toThrow('whatsapp: provider unreachable');
    server = http.createServer().listen(0);
  });
});

describe('msg91-sms adapter', () => {
  const adapter = () => msg91Notifier({ authKey: 'key-1', templateId: 'tpl-9', apiBase: base });

  it('posts the flow with the number and the message text', async () => {
    await adapter().send(to, message);
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/flow' });
    expect(seen[0]?.headers.authkey).toBe('key-1');
    expect(seen[0]?.body).toEqual({ template_id: 'tpl-9', recipients: [{ mobiles: '919000000001', var1: 'नौकरी पक्की हुई: शुभकामनाएँ' }] });
  });

  it('throws on a provider error', async () => {
    status = 500;
    await expect(adapter().send(to, message)).rejects.toThrow('sms: provider answered 500');
  });
});

describe('fcm adapter', () => {
  const sender = (codes: (string | null)[]): PushSender & { sent: unknown[] } => {
    const sent: unknown[] = [];
    return {
      sent,
      sendEachForMulticast: async m => {
        sent.push(m);
        return { responses: codes.map(code => (code ? { success: false, error: { code } } : { success: true })) };
      },
    };
  };

  it('sends a data message to every stored token', async () => {
    const fake = sender([null, null]);
    await fcmNotifier(fake).send(to, message);
    expect(fake.sent).toEqual([{ tokens: ['tok-a', 'tok-b'], data: { title: message.title, body: message.body, url: '/worker/applications' } }]);
  });

  it('succeeds when one token is dead and reports it', async () => {
    const result = await fcmNotifier(sender([null, 'messaging/registration-token-not-registered'])).send(to, message);
    expect(result.invalidTokens).toEqual(['tok-b']);
  });

  it('fails when no token accepted the message, carrying the dead tokens', async () => {
    const error = await fcmNotifier(sender(['messaging/registration-token-not-registered', 'messaging/internal-error']))
      .send(to, message)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotifyError);
    expect((error as NotifyError).invalidTokens).toEqual(['tok-a']);
  });

  it('fails when the user has no device', async () => {
    await expect(fcmNotifier(sender([])).send({ ...to, pushTokens: [] }, message)).rejects.toThrow(/no registered device/);
  });
});
