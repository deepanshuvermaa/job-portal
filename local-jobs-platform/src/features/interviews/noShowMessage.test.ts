import { describe, expect, it } from 'vitest';
import en from './strings.en';
import hi from './strings.hi';
import { noShowMessageKey } from './noShowMessage';

describe('noShowMessageKey', () => {
  it('explains each outcome, and every key has English and Hindi text', () => {
    const keys = [
      noShowMessageKey({ refunded: true, refund_skipped: null }, true),
      noShowMessageKey({ refunded: false, refund_skipped: 'monthly_limit' }, true),
      noShowMessageKey({ refunded: false, refund_skipped: 'nothing_paid' }, true),
      noShowMessageKey({ refunded: false, refund_skipped: 'already_refunded' }, false),
    ];
    expect(keys).toEqual(['interviews.noShowRefunded', 'interviews.noShowLimit', 'interviews.noShowNoRefund', 'interviews.noShowNoted']);
    for (const key of keys) {
      const name = key.split('.')[1] as keyof typeof en.interviews;
      expect(en.interviews[name]).toBeTruthy();
      expect(hi.interviews[name]).toBeTruthy();
    }
  });
});
