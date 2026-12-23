import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { getTranslation } from '../utils/translations';
import { sourceFiles } from './sourceFiles';

/** Text-bearing props: a string literal here is copy the user reads or a screen reader announces. */
const COPY_PROPS = new Set(['placeholder', 'title', 'alt', 'aria-label', 'label', 'helperText', 'description', 'confirmLabel', 'cancelLabel']);

/**
 * Literals that are not translatable copy. Keep this short and justified: brand and format
 * examples are the same in every language.
 */
const ALLOWED = new Set(['LocalJobs', '22AAAAA0000A1Z5', 'ABCDE1234F']);

const hasWords = (text: string) => /\p{L}/u.test(text) && !ALLOWED.has(text);

/** The launch hero is kept exactly as the owner designed it: its copy is bilingual on purpose, in both languages at once. */
const KEPT_AS_DESIGNED = new Set(['components/landing/LaunchHero.tsx']);

/** JSX text and copy-prop literals in one file. */
function literalsIn(path: string, text: string): string[] {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const copy = node.getText().replace(/\s+/g, ' ').trim();
      if (hasWords(copy)) found.push(copy);
    } else if (ts.isJsxAttribute(node) && COPY_PROPS.has(node.name.getText()) && node.initializer && ts.isStringLiteral(node.initializer)) {
      if (hasWords(node.initializer.text)) found.push(`${node.name.getText()}="${node.initializer.text}"`);
    } else if (ts.isJsxExpression(node) && node.expression && ts.isStringLiteral(node.expression) && !ts.isJsxAttribute(node.parent)) {
      if (hasWords(node.expression.text)) found.push(node.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe('hard-coded copy', () => {
  it('has no text literals in JSX; every user-facing string comes from a strings file', () => {
    expect(sourceFiles(['.tsx']).length).toBeGreaterThan(50); // the glob found the app
    const offenders = sourceFiles(['.tsx'])
      .filter(([path]) => !KEPT_AS_DESIGNED.has(path))
      .flatMap(([path, text]) => literalsIn(path, text).map((literal) => `${path}: ${literal}`));
    expect(offenders).toEqual([]);
  });

  it('catches a literal when there is one (guards the guard)', () => {
    expect(literalsIn('x.tsx', 'export const A = () => <p title="Hi">Hello</p>;')).toEqual(['title="Hi"', 'Hello']);
    expect(literalsIn('x.tsx', 'export const A = () => <p>{t("a.b")} {count} ₹</p>;')).toEqual([]);
  });
});

describe('translation keys used in code', () => {
  it('resolve in both languages for every literal t("namespace.key") call', () => {
    const missing: string[] = [];
    for (const [path, text] of sourceFiles()) {
      for (const match of text.matchAll(/\bt\(\s*['"]([A-Za-z][\w]*(?:\.[\w]+)+)['"]/g)) {
        const key = match[1];
        for (const lang of ['en', 'hi'] as const) {
          if (getTranslation(lang, key) === key) missing.push(`${path}: ${lang} ${key}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('passes values for every {placeholder} the text needs, so no "{name}" ever reaches the screen', () => {
    const unfilled: string[] = [];
    for (const [path, text] of sourceFiles()) {
      for (const match of text.matchAll(/\bt\(\s*['"]([A-Za-z][\w]*(?:\.[\w]+)+)['"]\s*\)/g)) {
        if (/\{\w+\}/.test(getTranslation('en', match[1]))) unfilled.push(`${path}: ${match[1]}`);
      }
    }
    expect(unfilled).toEqual([]);
  });
});
