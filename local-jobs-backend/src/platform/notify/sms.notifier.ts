import { postJson } from './http';
import type { Notifier } from './types';

export interface Msg91Config {
  authKey: string;
  templateId: string;
  apiBase: string;
}

/** MSG91 flow API: one DLT-approved template whose var1 carries the short message text. */
export function msg91Notifier(cfg: Msg91Config): Notifier {
  return {
    channel: 'sms',
    async send(to, message) {
      await postJson('sms', `${cfg.apiBase}/flow`, { authkey: cfg.authKey }, {
        template_id: cfg.templateId,
        recipients: [{ mobiles: `91${to.phone}`, var1: `${message.title}: ${message.body}` }],
      });
      return {};
    },
  };
}
