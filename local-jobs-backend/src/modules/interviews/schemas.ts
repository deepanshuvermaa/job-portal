import { z } from 'zod';
import { INTERVIEW_RESPONSES, INTERVIEW_TYPES } from '../../domain/constants';
import { idParam, optionalText } from '../../platform/http/validate';

const MAX_DAYS_AHEAD = 90;
const DAY_MS = 86_400_000;

export const scheduleInterviewBody = z.object({
  application_id: idParam,
  interview_type: z.enum(INTERVIEW_TYPES),
  scheduled_at: z.coerce
    .date()
    .refine(date => date.getTime() > Date.now(), 'Choose a time in the future')
    .refine(date => date.getTime() <= Date.now() + MAX_DAYS_AHEAD * DAY_MS, `Choose a date within the next ${MAX_DAYS_AHEAD} days`),
  duration_minutes: z.coerce.number().int().min(10).max(240).default(30),
  location: optionalText(300),
  notes: optionalText(1000),
});
export type ScheduleInterviewInput = z.infer<typeof scheduleInterviewBody>;

export const interviewParams = z.object({ id: idParam });
export type InterviewParams = z.infer<typeof interviewParams>;

/** No-show has its own endpoint (window and monthly cap); cancelling refunds through the database. */
export const interviewStatusBody = z.object({ status: z.enum(['completed', 'cancelled']) });
export type InterviewStatusInput = z.infer<typeof interviewStatusBody>;

export const respondBody = z.object({
  response: z.enum(INTERVIEW_RESPONSES),
  note: optionalText(300),
});
export type RespondInput = z.infer<typeof respondBody>;
