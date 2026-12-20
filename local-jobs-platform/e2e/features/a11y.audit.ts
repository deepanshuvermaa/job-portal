import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export const MIN_TEXT_PX = 16;
export const MIN_TARGET_PX = 44;

export interface AxeFinding { rule: string; impact: string | null | undefined; targets: string[] }

/** axe at WCAG 2.0 A and AA plus 2.2 AA (which adds target-size). */
export async function axeFindings(page: Page): Promise<AxeFinding[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  return violations.map((v) => ({ rule: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target.join(' ')) }));
}

/**
 * UX bar (UX_PRINCIPLES 6, 8) measured in the page: visible text of 16 px or more, buttons and links of
 * 44 px or more both ways, no disabled primary button, at most one primary action per card.
 * Runs in the browser, so it only uses DOM APIs.
 */
export function uxBarFindings(page: Page, limits = { text: MIN_TEXT_PX, target: MIN_TARGET_PX }): Promise<string[]> {
  return page.evaluate(({ text: minText, target: minTarget }) => {
    const found: string[] = [];
    const label = (el: Element) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).slice(0, 3).join('.') : ''} "${(el.textContent ?? '').trim().slice(0, 32)}"`;
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      const clipped = r.width <= 1 || r.height <= 1; // sr-only and collapsed elements are not on screen
      return !clipped && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
    };

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || !(node.textContent ?? '').trim() || el.closest('script,style,svg,noscript') || !shown(el)) continue;
      // Tab-bar labels sit under a 24 px icon in a fifth of the screen, so they hold 14 px (UX_PRINCIPLES 8).
      const floor = el.closest('nav') && getComputedStyle(el.closest('nav') as Element).position === 'fixed' ? 14 : minText;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < floor) found.push(`text ${size}px: ${label(el)}`);
    }

    const targets = document.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="link"], summary');
    for (const el of targets) {
      if (!shown(el)) continue;
      // A link inside a sentence is exempt (WCAG 2.5.8 inline exception); so is a link that is only a skip target.
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && (el.parentElement?.textContent ?? '').trim() !== (el.textContent ?? '').trim();
      if (inline) continue;
      const r = el.getBoundingClientRect();
      if (r.width < minTarget - 0.5 || r.height < minTarget - 0.5) found.push(`target ${Math.round(r.width)}x${Math.round(r.height)}: ${label(el)}`);
    }

    for (const el of document.querySelectorAll('[data-variant="primary"]')) {
      if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') found.push(`disabled primary: ${label(el)}`);
    }
    for (const card of document.querySelectorAll('.card')) {
      const own = [...card.querySelectorAll('[data-variant="primary"]')].filter((b) => b.closest('.card') === card && shown(b));
      if (own.length > 1) found.push(`${own.length} primary actions in one card: ${label(card)}`);
    }
    return found;
  }, limits);
}
