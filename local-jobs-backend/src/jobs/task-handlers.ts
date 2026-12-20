/**
 * Every background task handler the worker runs (src/platform/tasks). Add one line per kind; the kind's payload is
 * declared in TaskPayloads (src/platform/tasks/types.ts). A kind with no handler here stays pending, untouched.
 */
import { jobPublishedTask } from '../modules/job-alerts/instant';
import { aadhaarOcrTask } from '../modules/workers/aadhaar-ocr.task';
import { taskRegistry } from '../platform/tasks/runner';

export const TASK_REGISTRY = taskRegistry([jobPublishedTask, aadhaarOcrTask]);
