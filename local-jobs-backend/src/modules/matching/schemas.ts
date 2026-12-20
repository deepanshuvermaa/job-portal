import { z } from 'zod';
import { idParam } from '../../platform/http/validate';

export const inviteBody = z.object({ worker_id: idParam });
export type InviteInput = z.infer<typeof inviteBody>;
