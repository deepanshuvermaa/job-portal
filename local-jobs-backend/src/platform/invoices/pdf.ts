import path from 'node:path';
import PDFDocument from 'pdfkit';

/** Noto Sans Devanagari (SIL OFL 1.1, see fonts/OFL.txt) covers Latin, digits, rupee sign and Hindi. */
const FONT_PATH = path.resolve(__dirname, 'fonts/NotoSansDevanagari.ttf');
const MARGIN = 48;
const COLUMNS = { description: 0, taxable: 0.52, tax: 0.7, total: 0.86 } as const;

export interface InvoiceSeller {
  legalName: string;
  gstin?: string;
  address?: string;
  state: string;
}

export interface InvoiceDocument {
  invoiceNo: string;
  issuedAt: Date;
  buyerName: string;
  buyerGstin: string | null;
  placeOfSupply: string | null;
  plan: string | null;
  credits: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

/** Rupees with Indian digit grouping, from integer paise. */
export const formatPaise = (paise: number): string =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const issuedOn = (at: Date) => at.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });

function lineItem(invoice: InvoiceDocument): string {
  if (invoice.plan) return `${invoice.plan} plan, 30 days (${invoice.credits} credits) / ${invoice.plan} प्लान, 30 दिन`;
  return `${invoice.credits} credits / ${invoice.credits} क्रेडिट`;
}

function writeParties(doc: PDFKit.PDFDocument, invoice: InvoiceDocument, seller: InvoiceSeller): void {
  doc.fontSize(20).text('Tax Invoice / कर चालान', { align: 'left' }).moveDown(0.5);
  doc.fontSize(11).text(`${seller.legalName}${seller.gstin ? `  GSTIN ${seller.gstin}` : ''}`);
  if (seller.address) doc.text(seller.address);
  doc.moveDown();
  doc.text(`Invoice no / चालान संख्या: ${invoice.invoiceNo}`);
  doc.text(`Date / दिनांक: ${issuedOn(invoice.issuedAt)}`).moveDown();
  doc.text('Bill to / ग्राहक:');
  doc.text(invoice.buyerName);
  if (invoice.buyerGstin) doc.text(`GSTIN ${invoice.buyerGstin}`);
  doc.text(`Place of supply / आपूर्ति का स्थान: ${invoice.placeOfSupply ?? seller.state}`).moveDown();
}

function row(doc: PDFKit.PDFDocument, y: number, cells: [string, string, string, string]): void {
  const width = doc.page.width - MARGIN * 2;
  const x = (fraction: number) => MARGIN + width * fraction;
  doc.text(cells[0], x(COLUMNS.description), y, { width: width * 0.5 });
  doc.text(cells[1], x(COLUMNS.taxable), y, { width: width * 0.16, align: 'right' });
  doc.text(cells[2], x(COLUMNS.tax), y, { width: width * 0.14, align: 'right' });
  doc.text(cells[3], x(COLUMNS.total), y, { width: width * 0.14, align: 'right' });
  // Positioned text leaves the cursor in the last column; later lines start at the margin again.
  doc.x = MARGIN;
}

function writeTable(doc: PDFKit.PDFDocument, invoice: InvoiceDocument): void {
  const intra = invoice.igstPaise === 0;
  const taxPaise = invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise;
  row(doc, doc.y, ['Item / विवरण', 'Taxable', 'GST 18%', 'Total']);
  doc.moveTo(MARGIN, doc.y + 2).lineTo(doc.page.width - MARGIN, doc.y + 2).stroke();
  doc.moveDown(0.6);
  row(doc, doc.y, [lineItem(invoice), formatPaise(invoice.taxablePaise), formatPaise(taxPaise), formatPaise(invoice.totalPaise)]);
  doc.moveDown(2);
  if (intra) {
    doc.text(`CGST 9%: ${formatPaise(invoice.cgstPaise)}    SGST 9%: ${formatPaise(invoice.sgstPaise)}`);
  } else {
    doc.text(`IGST 18%: ${formatPaise(invoice.igstPaise)}`);
  }
}

/** Renders one invoice to a PDF buffer. Hindi labels sit next to the English ones. */
export function renderInvoicePdf(invoice: InvoiceDocument, seller: InvoiceSeller): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: MARGIN, info: { Title: invoice.invoiceNo, CreationDate: invoice.issuedAt } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font(FONT_PATH);
    writeParties(doc, invoice, seller);
    writeTable(doc, invoice);
    doc.moveDown().fontSize(12).text(`Total (inclusive of GST) / कुल (GST सहित): ${formatPaise(invoice.totalPaise)}`);
    doc.moveDown().fontSize(9).text('This is a computer-generated invoice. / यह कंप्यूटर से बना चालान है।');
    doc.end();
  });
}
