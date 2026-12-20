import { logger } from '../logger';
import type { Notifier } from './types';

/** Development and test channel: logs that a message would have been sent, never the phone number or text. */
export const consoleNotifier: Notifier = {
  channel: 'console',
  async send(to, message) {
    logger.info({ userId: to.userId, template: message.template, link: message.link }, 'notification (console channel)');
    return {};
  },
};
