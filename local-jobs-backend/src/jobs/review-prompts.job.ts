import { enqueueNotification } from '../platform/notify/enqueue';
import * as reviews from '../modules/reviews/repository';
import { istDate } from '../domain/ist';
import type { JobDefinition } from './types';

const DAY_MS = 86_400_000;
const PROMPT_AFTER_DAYS = 7;
/** Hires older than this are not prompted, so a long outage does not flood people with stale requests. */
const PROMPT_UNTIL_DAYS = 30;

/** Seven days after a hire, asks each side that has not reviewed yet. One prompt per person per hire. */
const job: JobDefinition = {
  name: 'review-prompts',
  schedule: '0 10 * * *',
  period: istDate,
  async run({ db, now }) {
    const due = await reviews.duePrompts(db, new Date(now.getTime() - PROMPT_UNTIL_DAYS * DAY_MS), new Date(now.getTime() - PROMPT_AFTER_DAYS * DAY_MS));
    for (const hire of due) {
      const params = { applicationId: hire.application_id, jobId: hire.job_id, jobTitle: hire.job_title };
      if (!hire.worker_reviewed) await enqueueNotification(db, { userId: hire.worker_id, template: 'review_prompt', params, dedupeKey: hire.application_id });
      if (!hire.employer_reviewed) await enqueueNotification(db, { userId: hire.employer_id, template: 'review_prompt', params, dedupeKey: hire.application_id });
    }
  },
};

export default job;
