import { enqueueNotification } from '../platform/notify/enqueue';
import * as interviews from '../modules/interviews/repository';
import { quarterHour } from './period-keys';
import type { JobDefinition } from './types';

const HOUR_MS = 3_600_000;

/**
 * Reminds both parties about 24 hours and 2 hours before an interview. The windows are wider than the
 * 15-minute cadence so a missed run is caught by the next one, and the outbox dedupe key (the interview
 * id) makes sure each reminder is sent once however often the window is scanned.
 */
const job: JobDefinition = {
  name: 'interview-reminders',
  schedule: '*/15 * * * *',
  period: quarterHour,
  async run({ db, now }) {
    const windows = [
      { template: 'interview_reminder_24h', from: 22, to: 24 },
      { template: 'interview_reminder_2h', from: 0, to: 2 },
    ] as const;
    for (const { template, from, to } of windows) {
      const due = await interviews.scheduledBetween(db, new Date(now.getTime() + from * HOUR_MS), new Date(now.getTime() + to * HOUR_MS));
      for (const interview of due) {
        const params = { interviewId: interview.id, jobTitle: interview.job_title ?? '', scheduledAt: interview.scheduled_at.toISOString() };
        for (const userId of [interview.worker_id, interview.employer_id]) {
          await enqueueNotification(db, { userId, template, params, dedupeKey: interview.id });
        }
      }
    }
  },
};

export default job;
