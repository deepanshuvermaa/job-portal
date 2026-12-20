import { z } from 'zod';

export const subscribeBody = z.object({ plan: z.string().trim().min(1).max(50) });
export type SubscribeInput = z.infer<typeof subscribeBody>;
