const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
// Razorpay's theme option needs a literal colour; this is primary-600.
const BRAND_COLOR = '#2563eb';

export interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: 'payment.failed', handler: () => void) => void;
}

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

/** Why a checkout did not complete; the UI maps each to its own message. */
export class CheckoutError extends Error {
  readonly reason: 'unavailable' | 'dismissed' | 'failed';
  constructor(reason: CheckoutError['reason']) {
    super(`checkout ${reason}`);
    this.reason = reason;
  }
}

let scriptPromise: Promise<RazorpayConstructor> | null = null;

/** Loads checkout.js once, on first purchase, so it never weighs on other pages. */
function loadRazorpay(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  scriptPromise ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new CheckoutError('unavailable')));
    script.onerror = () => reject(new CheckoutError('unavailable'));
    document.body.appendChild(script);
  }).catch((error) => {
    scriptPromise = null;
    throw error;
  });
  return scriptPromise;
}

export interface CheckoutOptions {
  key: string;
  orderId: string;
  description: string;
}

/** Opens Razorpay for a server-created order; resolves with the signed response to verify. */
export async function openCheckout({ key, orderId, description }: CheckoutOptions): Promise<RazorpaySuccess> {
  const Razorpay = await loadRazorpay();
  return new Promise<RazorpaySuccess>((resolve, reject) => {
    // Razorpay keeps its window open after a failed attempt so the user can retry,
    // so a failure only settles the promise once the window is closed.
    let attemptFailed = false;
    const instance = new Razorpay({
      key,
      order_id: orderId,
      name: 'LocalJobs',
      description,
      currency: 'INR',
      theme: { color: BRAND_COLOR },
      handler: (response: RazorpaySuccess) => resolve(response),
      modal: { ondismiss: () => reject(new CheckoutError(attemptFailed ? 'failed' : 'dismissed')) },
    });
    instance.on('payment.failed', () => {
      attemptFailed = true;
    });
    instance.open();
  });
}
