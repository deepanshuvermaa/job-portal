/**
 * W2-E1 routes: the voice intro. The profile GET/PUT rows are in test/authz-matrix.test.ts.
 * The shared runner sends a PNG, which the audio filter refuses, so a worker is told 400 rather than 200.
 */
import { WORKER_ONLY, runAuthzMatrix } from '../helpers/authz';

runAuthzMatrix([
  { method: 'post', path: '/api/workers/voice-intro', upload: { field: 'audio', documentType: 'voice_intro' }, expect: { ...WORKER_ONLY, worker: 400, otherWorker: 400 } },
  { method: 'delete', path: '/api/workers/voice-intro', expect: WORKER_ONLY },
]);
