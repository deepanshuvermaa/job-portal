import { describe, expect, it } from 'vitest';
import { formatPaise, renderInvoicePdf, type InvoiceDocument } from './pdf';

const invoice: InvoiceDocument = {
  invoiceNo: 'LJ/2026-27/000001',
  issuedAt: new Date('2026-12-20T05:00:00Z'),
  buyerName: 'श्री गणेश स्टोर',
  buyerGstin: null,
  placeOfSupply: 'Madhya Pradesh',
  plan: null,
  credits: 15,
  taxablePaise: 33_814,
  cgstPaise: 3043,
  sgstPaise: 3043,
  igstPaise: 0,
  totalPaise: 39_900,
};

describe('renderInvoicePdf', () => {
  it('produces a PDF with the Devanagari font embedded', async () => {
    const pdf = await renderInvoicePdf(invoice, { legalName: 'LocalJobs', state: 'Madhya Pradesh' });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5_000);
    expect(pdf.toString('latin1')).toContain('NotoSansDevanagari');
  });

  it('formats paise with Indian grouping', () => {
    expect(formatPaise(12_345_600)).toBe('₹1,23,456.00');
    expect(formatPaise(5)).toBe('₹0.05');
  });
});
