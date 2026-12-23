/**
 * Fakes for the external providers: Firebase Admin, Cloudinary, Tesseract and Razorpay.
 * Nothing here performs I/O.
 */
import { vi } from 'vitest';

// ---- Firebase Admin: ID tokens look like `fb:<uid>:+91<phone>` ----
export const firebaseToken = (uid: string, phone10: string) => `fb:${uid}:+91${phone10}`;

const firebaseApps: object[] = [];
export const verifyIdToken = vi.fn(async (token: string) => {
  const match = /^fb:([^:]+):(\+\d{10,13})$/.exec(String(token ?? ''));
  if (!match) throw new Error('Firebase ID token has invalid signature');
  return { uid: match[1], phone_number: match[2] };
});

/** Records the uids whose Auth user was deleted; tests make it throw to simulate a provider outage. */
export const deleteFirebaseAuthUser = vi.fn(async (_uid: string) => undefined);

/** No Firebase login exists for any number unless a test says so; a created one gets the uid `fb-<phone>`. */
export const getFirebaseUserByPhone = vi.fn(async (_phone: string): Promise<{ uid: string }> => {
  throw Object.assign(new Error('There is no user record corresponding to the provided identifier.'), { code: 'auth/user-not-found' });
});
export const createFirebaseUser = vi.fn(async ({ phoneNumber }: { phoneNumber: string }) => ({ uid: `fb-${phoneNumber.slice(-10)}` }));

export const firebaseAdminMock = {
  apps: firebaseApps,
  initializeApp: vi.fn(() => {
    const app = {};
    firebaseApps.push(app);
    return app;
  }),
  credential: { cert: vi.fn(() => ({})) },
  auth: () => ({ verifyIdToken, deleteUser: deleteFirebaseAuthUser, getUserByPhoneNumber: getFirebaseUserByPhone, createUser: createFirebaseUser }),
};

// ---- Cloudinary v2 ----
export interface RecordedUpload {
  folder?: string;
  public_id?: string;
  type?: string;
  resource_type?: string;
}
export const cloudinaryUploads: RecordedUpload[] = [];

export const cloudinaryMock = {
  config: vi.fn(),
  uploader: {
    upload_stream: (options: RecordedUpload, callback: (error: unknown, result?: object) => void) => ({
      end: () => {
        cloudinaryUploads.push({ ...options });
        const type = options.type ?? 'upload';
        const publicId = `${options.folder}/${options.public_id}`;
        callback(undefined, {
          public_id: publicId,
          type,
          format: 'png',
          resource_type: 'image',
          secure_url: `https://res.cloudinary.com/test-cloud/image/${type}/v1/${publicId}.png`,
        });
      },
    }),
  },
  utils: {
    private_download_url: (publicId: string, format: string, options: { type?: string; expires_at?: number }) =>
      `https://api.cloudinary.com/v1_1/test-cloud/image/download?public_id=${encodeURIComponent(publicId)}` +
      `&format=${format}&type=${options.type}&expires_at=${options.expires_at}&signature=test-signature`,
  },
  api: {
    delete_resources_by_prefix: vi.fn(async (_prefix: string, _options: { resource_type: string; type: string }) => ({ deleted: {}, partial: false })),
    resource: vi.fn(async (publicId: string, options: { type?: string } = {}) => ({
      public_id: publicId,
      format: 'png',
      type: options.type ?? 'upload',
      resource_type: 'image',
    })),
  },
};

// ---- Tesseract: the text contains a Verhoeff-valid Aadhaar number ----
export const OCR_TEXT = 'GOVERNMENT OF INDIA NAME: RAVI KUMAR DOB 01/01/1995 2345 6789 0124';
export const tesseractMock = {
  recognize: vi.fn(async () => ({ data: { text: OCR_TEXT } })),
};

// ---- Razorpay ----
let orderSeq = 0;
export interface RecordedOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  notes: Record<string, string>;
}
export const razorpayOrders: RecordedOrder[] = [];

export class FakeRazorpay {
  orders = {
    create: vi.fn(async (options: Omit<RecordedOrder, 'id'>) => {
      const order = { id: `order_rzp_${++orderSeq}`, ...options };
      razorpayOrders.push(order);
      return order;
    }),
  };

  /** The SDK's axios instance, where the gateway sets its request timeout. */
  static instances: FakeRazorpay[] = [];

  api = { rq: { defaults: {} as { timeout?: number } } };

  constructor(options: { key_id?: string; key_secret?: string }) {
    if (!options?.key_id || !options?.key_secret) throw new Error('`key_id` and `key_secret` are mandatory');
    FakeRazorpay.instances.push(this);
  }
}

/** A minimal valid 1×1 PNG. */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
