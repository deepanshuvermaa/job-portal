/** Authorization matrix for the W2-A notification routes (preferences and push tokens). */
import { AUTHED, runAuthzMatrix, type RouteCase } from '../helpers/authz';

const TOKEN = 'fcm-token-0123456789abcdefghij';
const PREFS = { whatsapp: true, push: true, sms_fallback: false, quiet_start: '22:00', quiet_end: '07:00' };

const ROUTES: RouteCase[] = [
  { method: 'get', path: '/api/notifications/preferences', expect: AUTHED },
  { method: 'put', path: '/api/notifications/preferences', body: PREFS, expect: AUTHED },
  { method: 'post', path: '/api/notifications/push-tokens', body: { token: TOKEN }, expect: AUTHED },
  { method: 'delete', path: '/api/notifications/push-tokens', body: { token: TOKEN }, expect: AUTHED },
];

runAuthzMatrix(ROUTES);
