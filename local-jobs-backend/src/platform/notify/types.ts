export type Language = 'hi' | 'en';
export type Channel = 'whatsapp' | 'push' | 'sms' | 'console';

/** What an adapter needs to reach one person. */
export interface Recipient {
  userId: string;
  /** Ten-digit Indian number without the +91 prefix. */
  phone: string;
  language: Language;
  pushTokens: string[];
}

/** A notification rendered for one recipient, in their language. */
export interface RenderedMessage {
  template: string;
  title: string;
  body: string;
  /** App path the notification opens, e.g. /worker/applications. */
  link: string;
  /** Null when the template has no approved WhatsApp message. */
  whatsapp: { name: string; variables: string[] } | null;
}

export interface SendResult {
  /** FCM tokens the provider rejected as unregistered, although others were reached; the dispatcher deletes them. */
  invalidTokens?: string[];
}

/** A provider boundary (ARCHITECTURE §1 principle 4). `send` throws when the provider did not accept the message. */
export interface Notifier {
  channel: Channel;
  send(to: Recipient, message: RenderedMessage): Promise<SendResult>;
}

export class NotifyError extends Error {
  constructor(
    readonly channel: Channel,
    message: string,
    /** FCM tokens the provider reported as dead, so the dispatcher can forget them even on failure. */
    readonly invalidTokens: string[] = [],
  ) {
    super(`${channel}: ${message}`);
    this.name = 'NotifyError';
  }
}
