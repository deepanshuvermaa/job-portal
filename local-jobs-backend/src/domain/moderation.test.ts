import { describe, expect, it } from 'vitest';
import { assessJob, findRiskyPhrases } from './moderation';

const job = (description: string, title = 'Delivery rider') => ({ title, description });

describe('assessJob', () => {
  it('publishes an ordinary job from a verified employer', () => {
    expect(assessJob(job('Deliver parcels in Indore. Salary 15000 per month, PF and food included.'))).toEqual({ decision: 'publish', reasons: [] });
  });

  it.each([
    'Joining ke liye registration fee Rs 500 dena hoga',
    'Pay a SECURITY DEPOSIT of 2000 on day one',
    'security amount ₹1000 refundable',
    'Registration-fees: 300',
    'कमरा और खाना मिलेगा। रजिस्ट्रेशन फीस 500 रुपये',
    'काम के लिए पहले पैसे जमा करने होंगे',
    'सिक्योरिटी डिपॉजिट 2000',
    'Pay to apply, limited seats',
    'paise jama karne honge',
  ])('holds a job that asks for money: %s', description => {
    const result = assessJob(job(description));
    expect(result.decision).toBe('hold');
    expect(result.reasons[0]).toMatchObject({ code: 'RISKY_PHRASE' });
  });

  it('also reads the title', () => {
    expect(assessJob(job('Good pay', 'Data entry (registration fee 200)')).decision).toBe('hold');
  });

  it('does not hold an ad that promises there is no charge', () => {
    expect(assessJob(job('No deposit. No registration fee. Walk in with your ID.')).decision).toBe('publish');
    expect(assessJob(job('कोई सिक्योरिटी डिपॉजिट नहीं, बिना रजिस्ट्रेशन फीस के जॉइन करें')).decision).toBe('publish');
  });

  it('matches whole words only', () => {
    expect(findRiskyPhrases('Work at the depository counter')).toEqual([]);
  });

  it.each([
    'Pay Rs 500 to get job. Send money first on UPI',
    'SEND   MONEY to confirm your seat',
    'sendmoney now',
    'PAY-FIRST then join',
    'Advance Payment of 300',
    'नौकरी के लिए 500 रुपये फीस देनी होगी',
    'ज्वाइनिंग के लिए शुल्क लगेगा',
    'पहले पैसे भेजो फिर काम मिलेगा',
    'पैसे भेजें और जॉइन करें',
    'एडवांस दें, सीट पक्की',
    'जमा राशि 1000',
    'paise bhejo pehle',
  ])('holds scam wording in English, Hindi and Hinglish: %s', description => {
    expect(assessJob(job(description)).decision).toBe('hold');
  });

  it('reports one phrase for one wording, not the shorter phrase inside it', () => {
    expect(findRiskyPhrases('Registration fee 500')).toEqual(['registration fee']);
  });

  it('lets "no fees" and "फीस नहीं" through', () => {
    expect(assessJob(job('No fees at all, walk in')).decision).toBe('publish');
    expect(assessJob(job('कोई फीस नहीं लगेगी')).decision).toBe('publish');
  });
});

describe('money demands in Hinglish and Hindi', () => {
  it.each([
    'UPI pe 300 bhejo tabhi job milegi',
    'upi  PE   300 BHEJO',
    'Rs 1000 dene honge training ke liye',
    'joining ke liye 2000 rupaye lagenge',
    'Paytm par ₹500 transfer karo',
    'PhonePe 9876543210 pe 200 bhej do',
    'Phone Pe pe 500 bhejiye',
    'Send 300 on Google Pay to confirm',
    'Bank account me 1000 jama karo',
    'job ke liye paise dene honge',
    'Pehle payment karo phir joining',
    'Naukri ke liye paise lagenge',
    'ID card charges 300 lagenge',
    'Uniform deposit 500',
    'Advance 1000 dena padega',
    'GPay pe 500 rs pay karo, kaam pakka',
    'यूपीआई पर 500 रुपये भेजो',
    'नौकरी के लिए पैसे देने होंगे',
    'जॉइनिंग के लिए 2000 रुपये लगेंगे',
    'पेटीएम से 300 रुपये जमा करें',
    'पहले पेमेंट करें फिर जॉइन',
    'Security charges 1000 jama karo',
  ])('holds: %s', description => {
    expect(findRiskyPhrases(description).length).toBeGreaterThan(0);
    expect(assessJob(job(description)).decision).toBe('hold');
  });

  it.each([
    'Salary 15000 per month, PF included',
    'UPI se salary milegi',
    '₹500 daily wage, khana free',
    'Salary bank account me transfer hogi',
    'Send your CV on WhatsApp, salary bank account me milegi',
    'Security guard needed, salary 14000',
    'Free uniform and food provided',
    'Pay on the 7th of every month through UPI',
    'Joining bonus ₹2000 after one month',
    'Advance salary available after 1 month',
    'Rs 500 per day, khana dena hoga company ki taraf se',
    'Customers se UPI pe payment lena hoga',
    'No registration fee, no charges. Job ke liye paise nahi lagenge',
    'काम के लिए पैसे मिलेंगे, सैलरी 12000 महीना',
    'वेतन बैंक खाते में मिलेगा',
  ])('publishes ordinary pay text: %s', description => {
    expect(findRiskyPhrases(description)).toEqual([]);
  });
});
