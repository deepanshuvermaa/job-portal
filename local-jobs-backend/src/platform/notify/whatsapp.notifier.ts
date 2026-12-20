import { NotifyError, type Notifier } from './types';
import { postJson } from './http';

export interface WhatsAppConfig {
  token: string;
  phoneId: string;
  /** Graph API root including the version, e.g. https://graph.facebook.com/v21.0 */
  apiBase: string;
}

/** Meta WhatsApp Cloud API template messages; the template name and ordered variables come from the registry. */
export function whatsappNotifier(cfg: WhatsAppConfig): Notifier {
  return {
    channel: 'whatsapp',
    async send(to, message) {
      if (!message.whatsapp) throw new NotifyError('whatsapp', 'template has no WhatsApp message');
      await postJson('whatsapp', `${cfg.apiBase}/${cfg.phoneId}/messages`, { authorization: `Bearer ${cfg.token}` }, {
        messaging_product: 'whatsapp',
        to: `91${to.phone}`,
        type: 'template',
        template: {
          name: message.whatsapp.name,
          language: { code: to.language },
          components: [{ type: 'body', parameters: message.whatsapp.variables.map(text => ({ type: 'text', text })) }],
        },
      });
      return {};
    },
  };
}
