/**
 * Contract surface kept for callers outside the auth feature (CONTRACTS §5: App.tsx uses
 * `loadCurrentUser`). The implementation lives in features/auth/api.ts.
 */
export { loadCurrentUser } from '../features/auth/api';
