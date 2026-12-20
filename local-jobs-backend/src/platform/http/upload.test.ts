import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from './error-handler';
import { detectKind, upload } from './upload';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const PDF = Buffer.from('%PDF-1.7\n%');
const HTML = Buffer.from('<html><script>alert(1)</script></html>');

const app = express();
app.post('/up', upload.single('document'), (req: express.Request, res: express.Response) => {
  res.json({ ok: true, size: req.file?.size ?? 0 });
});
app.use(errorHandler);

const send = (buffer: Buffer, filename: string, contentType: string) =>
  request(app).post('/up').attach('document', buffer, { filename, contentType });

describe('upload content checks', () => {
  it('recognises JPEG, PNG and PDF by their bytes only', () => {
    expect([detectKind(PNG), detectKind(JPEG), detectKind(PDF), detectKind(HTML), detectKind(Buffer.alloc(0))]).toEqual(['png', 'jpeg', 'pdf', null, null]);
  });

  it.each([
    ['a PNG', PNG, 'photo.png', 'image/png'],
    ['a JPEG named .jpg', JPEG, 'id.jpg', 'image/jpeg'],
    ['a PDF', PDF, 'resume.pdf', 'application/pdf'],
  ])('accepts %s whose bytes match its name and type', async (_case, buffer, name, type) => {
    const res = await send(buffer, name, type);
    expect(res.status).toBe(200);
    expect(res.body.size).toBe(buffer.length);
  });

  it.each([
    ['HTML renamed to .png', HTML, 'evil.png', 'image/png'],
    ['a PDF renamed to .jpg', PDF, 'id.jpg', 'image/jpeg'],
    ['a PNG declared as a PDF', PNG, 'photo.png', 'application/pdf'],
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'logo.svg', 'image/svg+xml'],
  ])('refuses %s with 400 VALIDATION_ERROR', async (_case, buffer, name, type) => {
    const res = await send(buffer, name, type);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a multipart body with too many text fields', async () => {
    let req = request(app).post('/up');
    for (let i = 0; i < 20; i++) req = req.field(`f${i}`, 'x');
    const res = await req.attach('document', PNG, { filename: 'p.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a text field over 10 KB', async () => {
    const res = await request(app).post('/up').field('note', 'x'.repeat(11 * 1024)).attach('document', PNG, { filename: 'p.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
  });
});
