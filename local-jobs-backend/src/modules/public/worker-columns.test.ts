import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WORKER_CARD_COLUMNS } from './worker-columns';

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return full.endsWith('.ts') && !full.endsWith('.test.ts') ? [full] : [];
  });

describe('the public worker card is defined once (#19, wave 4)', () => {
  it('has no private field', () => {
    for (const column of WORKER_CARD_COLUMNS) expect(column).not.toMatch(/phone|aadhaar|address|resume|date_of_birth|document/);
  });

  it('is not copied into another column list', () => {
    const src = path.resolve(__dirname, '../..');
    // A copy is a list that names these three card fields together, line by line.
    const copies = sources(src)
      .filter(file => !file.endsWith(path.join('public', 'worker-columns.ts')))
      .filter(file => /'wp\.user_id',\s*\n\s*'wp\.full_name',\s*\n\s*'wp\.city',/.test(readFileSync(file, 'utf8')))
      .map(file => path.relative(src, file));
    expect(copies).toEqual([]);
  });
});
