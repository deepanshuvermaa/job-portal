/**
 * Auth funnel analytics (plan §4 quality bar). No vendor is wired yet: `track` forwards
 * to a sink that does nothing until `setAnalyticsSink` is called. Never pass phone
 * numbers, codes or tokens in props.
 */

export type AuthEvent =
  | 'auth_viewed'
  | 'otp_requested'
  | 'otp_send_failed'
  | 'otp_verified'
  | 'signup_role_selected'
  | 'signup_completed';

export type AuthEventProps = Record<string, string | number | boolean | undefined>;

type Sink = (event: AuthEvent, props: AuthEventProps) => void;

const noop: Sink = () => {};
let sink: Sink = noop;

/** Wire a vendor (or a test spy). Pass `null` to go back to the no-op. */
export function setAnalyticsSink(next: Sink | null): void {
  sink = next ?? noop;
}

export function track(event: AuthEvent, props: AuthEventProps = {}): void {
  try {
    sink(event, props);
  } catch {
    // Analytics must never break the login flow.
  }
}
