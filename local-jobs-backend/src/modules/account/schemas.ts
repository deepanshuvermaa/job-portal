import { z } from 'zod';
import { CURRENT_TERMS_VERSION } from './constants';

/** Consent is only ever given to the version the server currently publishes. */
export const consentBody = z.object({
  terms_version: z.literal(CURRENT_TERMS_VERSION),
  whatsapp_opt_in: z.boolean().optional(),
});
export type ConsentInput = z.infer<typeof consentBody>;

/** The language the app is used in, which is also the language of every message sent to the person. */
export const languageBody = z.object({ language: z.enum(['en', 'hi']) });
export type LanguageInput = z.infer<typeof languageBody>;
