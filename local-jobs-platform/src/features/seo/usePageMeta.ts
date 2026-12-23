import { useEffect } from 'react';
import type { SeoPage } from './api';

type Undo = () => void;

/** Sets one attribute of the head tag matching `selector` (adding the tag if missing); returns how to put it back. */
function setHeadTag(selector: string, tag: string, attrs: Record<string, string>, key: string, value: string): Undo {
  const existing = document.head.querySelector(selector);
  if (existing) {
    const before = existing.getAttribute(key);
    existing.setAttribute(key, value);
    return () => (before === null ? existing.removeAttribute(key) : existing.setAttribute(key, before));
  }
  const created = document.createElement(tag);
  Object.entries({ ...attrs, [key]: value }).forEach(([name, v]) => created.setAttribute(name, v));
  document.head.appendChild(created);
  return () => created.remove();
}

/**
 * Keeps the head in step with a public page as the app moves between pages without a reload: title, description,
 * robots, canonical, hreflang alternates, Open Graph and the `<html lang>`. A first load already has all of them from
 * the server (with the page's JSON-LD), so this changes nothing there. Everything is put back when the page leaves.
 */
export function usePageMeta(page: SeoPage | undefined): void {
  useEffect(() => {
    if (!page) return;
    const meta = (attr: 'name' | 'property', name: string, content: string) =>
      setHeadTag(`meta[${attr}="${name}"]`, 'meta', { [attr]: name }, 'content', content);
    const undo: Undo[] = [
      meta('name', 'description', page.description),
      meta('name', 'robots', page.robots),
      meta('property', 'og:title', page.title),
      meta('property', 'og:description', page.description),
      meta('property', 'og:url', page.canonical),
      meta('property', 'og:locale', page.lang === 'hi' ? 'hi_IN' : 'en_IN'),
      setHeadTag('link[rel="canonical"]', 'link', { rel: 'canonical' }, 'href', page.canonical),
    ];

    const title = document.title;
    document.title = page.title;
    undo.push(() => (document.title = title));

    const lang = document.documentElement.lang;
    document.documentElement.lang = page.lang;
    undo.push(() => (document.documentElement.lang = lang));

    const earlier = [...document.head.querySelectorAll('link[rel="alternate"][hreflang]')];
    earlier.forEach((link) => link.remove());
    const alternates = (
      [
        ['en', page.alternates.en],
        ['hi', page.alternates.hi],
        ['x-default', page.alternates.en],
      ] as const
    ).map(([hreflang, href]) => {
      const link = document.createElement('link');
      Object.assign(link, { rel: 'alternate', hreflang, href });
      document.head.appendChild(link);
      return link;
    });
    undo.push(() => {
      alternates.forEach((link) => link.remove());
      earlier.forEach((link) => document.head.appendChild(link));
    });

    return () => undo.reverse().forEach((fn) => fn());
  }, [page]);
}
