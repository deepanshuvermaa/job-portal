import { z } from 'zod';
import { PRIVATE_DOCUMENT_KINDS } from '../../domain/constants';
import { idParam } from '../../platform/http/validate';

export const signedUrlQuery = z.object({ user_id: idParam, kind: z.enum(PRIVATE_DOCUMENT_KINDS) });
export type SignedUrlQuery = z.infer<typeof signedUrlQuery>;
