import { z } from 'zod';
import { blankToNull, idParam } from '../../platform/http/validate';

export const unlockBody = z.object({
  worker_id: idParam,
  application_id: blankToNull(idParam.nullable()).optional(),
});
export type UnlockInput = z.infer<typeof unlockBody>;

export const unlockParams = z.object({ worker_id: idParam });
export type UnlockParams = z.infer<typeof unlockParams>;
