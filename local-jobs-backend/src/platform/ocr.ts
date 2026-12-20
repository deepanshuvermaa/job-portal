/**
 * Aadhaar OCR with Tesseract. Only the last four digits and the printed name are kept;
 * the full number never leaves this function (CONTRACTS §3).
 */
import Tesseract from 'tesseract.js';

export interface AadhaarScan {
  last4: string;
  name: string | null;
  confidence: number;
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** 12 digits with a valid Verhoeff check digit. */
export function isValidAadhaar(digits: string): boolean {
  if (!/^\d{12}$/.test(digits)) return false;
  let checksum = 0;
  [...digits].reverse().forEach((digit, i) => {
    checksum = VERHOEFF_D[checksum][VERHOEFF_P[i % 8][Number(digit)]];
  });
  return checksum === 0;
}

/**
 * Every 12-digit run and every three consecutive 4-digit groups. Sliding over the groups matters:
 * a printed date before the number (e.g. "1995 2345 6789 0124") must not swallow its first group.
 */
function aadhaarCandidates(text: string): string[] {
  const groups = text.match(/\d+/g) ?? [];
  const candidates = groups.filter(group => group.length === 12);
  for (let i = 0; i + 2 < groups.length; i++) {
    const window = groups.slice(i, i + 3);
    if (window.every(group => group.length === 4)) candidates.push(window.join(''));
  }
  return candidates;
}

export function parseAadhaarText(text: string): AadhaarScan | null {
  const normalized = text.replace(/\s+/g, ' ').toUpperCase();
  const candidate = aadhaarCandidates(normalized).find(isValidAadhaar);
  if (!candidate) return null;
  const name = normalized.match(/NAME[:\s]+([A-Z\s]{3,50})/)?.[1]?.trim() ?? null;
  return { last4: candidate.slice(-4), name, confidence: 85 };
}

export async function scanAadhaar(image: Buffer): Promise<AadhaarScan | null> {
  const result = await Tesseract.recognize(image, 'eng+hin');
  return parseAadhaarText(result.data.text);
}
