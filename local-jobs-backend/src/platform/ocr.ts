/**
 * Aadhaar OCR with Tesseract. Only the last four digits and the printed name are kept;
 * the full number never leaves this function (CONTRACTS §3). `namesMatch` compares that name with a profile.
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

/** Lines that are part of every card, never a person's name. */
const NOT_A_NAME = /\b(?:GOVERNMENT|INDIA|AADHAAR|UNIQUE|AUTHORITY|FATHER|MOTHER|HUSBAND|ADDRESS|DOB|BIRTH|MALE|FEMALE|ENROLMENT)\b|\b[SDWC]\s*\/\s*O\b/;
const BIRTH_LINE = /DOB|D\.O\.B|BIRTH|YOB|जन्म/i;

/**
 * The printed English name. A "Name:" label wins when present; otherwise it is the line above the date or year of birth,
 * which is where the card prints it. Only a line of 2 to 5 Latin words can be a name.
 */
function aadhaarName(text: string): string | null {
  const labelled = text.toUpperCase().replace(/\s+/g, ' ').match(/NAME[:\s]+([A-Z\s]{3,50}?)(?=\s+(?:DOB|D\.O\.B|YEAR|YOB|MALE|FEMALE|\d)|$)/)?.[1]?.trim();
  if (labelled) return labelled;
  const lines = text.split(/\r?\n/).map(line => line.trim().toUpperCase());
  const birth = lines.findIndex(line => BIRTH_LINE.test(line));
  for (let i = birth - 1; i >= Math.max(0, birth - 3); i--) {
    const line = lines[i] ?? '';
    if (NOT_A_NAME.test(line)) continue;
    const words = line.replace(/[^A-Z .']/g, ' ').split(/\s+/).filter(word => word.length > 1);
    if (words.length >= 2 && words.length <= 5) return words.join(' ');
  }
  return null;
}

export function parseAadhaarText(text: string, confidence = 0): AadhaarScan | null {
  const normalized = text.replace(/\s+/g, ' ').toUpperCase();
  const candidate = aadhaarCandidates(normalized).find(isValidAadhaar);
  if (!candidate) return null;
  return { last4: candidate.slice(-4), name: aadhaarName(text), confidence: Math.round(confidence) };
}

export async function scanAadhaar(image: Buffer): Promise<AadhaarScan | null> {
  const result = await Tesseract.recognize(image, 'eng+hin');
  return parseAadhaarText(result.data.text, result.data.confidence ?? 0);
}

const nameWords = (name: string) =>
  name.toUpperCase().normalize('NFKD').replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(word => word.length > 1);

/** At most one letter added, dropped or changed: what OCR usually gets wrong in a printed word. */
function nearlySame(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i + 1), b.slice(i + 1)];
  return x === y || a.slice(i) === y || x === b.slice(i);
}

/**
 * Whether the name on an ID belongs to the profile: every word of the profile name is on the ID (an OCR slip of one
 * letter allowed), and at least two words match, so a lone first name never vouches for a whole ID. Middle names
 * on the ID that the profile leaves out are fine ("Rahul Sharma" matches "RAHUL KUMAR SHARMA").
 */
export function namesMatch(profileName: string | null | undefined, idName: string | null | undefined): boolean {
  if (!profileName || !idName) return false;
  const mine = nameWords(profileName);
  const theirs = nameWords(idName);
  if (mine.length < 2 || theirs.length < 2) return false;
  return mine.every(word => theirs.some(other => nearlySame(word, other)));
}
