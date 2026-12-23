/**
 * Text renderings of SEO pages: the app shell (index.html) filled in with one page's head tags, JSON-LD and a small
 * readable pre-render that React replaces on mount, plus robots.txt and the sitemaps. Every interpolated string is
 * escaped here, and every replacement is a function, so "$&" in a job title stays text.
 */
import { formatNumber } from './copy';
import type { SeoBuild, SeoLink, SeoPage } from './service';

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** For text and attribute values alike (also valid in XML). */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ENTITIES[char]);

const LINE_SEPARATORS = new RegExp('[\\u2028\\u2029]', 'g');
/** JSON inside <script type="application/ld+json">: no "<" can close the script, no U+2028/2029 can break a line. */
export const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(LINE_SEPARATORS, char => `\\u${char.charCodeAt(0).toString(16)}`);

/** A whole start tag (with its line), honouring quoted attribute values that contain ">". */
const startTags = (name: string) => new RegExp(`[ \\t]*<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>(?:\\r?\\n)?`, 'gi');
const TITLE = /[ \t]*<title\b[^>]*>[\s\S]*?<\/title\s*>(?:\r?\n)?/gi;
const SCRIPT = /[ \t]*<script\b[^>]*>([\s\S]*?)<\/script\s*>(?:\r?\n)?/gi;
const HTML_TAG = /<html\b(?:[^>"']|"[^"]*"|'[^']*')*>/i;
const ROOT = /<div\s+id=(["']?)root\1\s*>\s*<\/div>/i;

/** A tag's attributes by lower-cased name. Quoted values are consumed whole, so text inside them is never a name. */
function attributes(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name, double, single, bare] of tag.matchAll(/\s([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    found.set(name.toLowerCase(), (double ?? single ?? bare ?? '').toLowerCase());
  }
  return found;
}

/** The shell's own tags that every SEO page brings its own version of (meta by name or property). */
const PAGE_META = new Set([
  'title',
  'description',
  'robots',
  'og:title',
  'og:description',
  'og:url',
  'og:locale',
  'og:locale:alternate',
  'twitter:title',
  'twitter:description',
  'twitter:url',
]);

function withoutShellPageTags(shell: string): string {
  return (
    shell
      .replace(TITLE, () => '')
      .replace(startTags('meta'), tag => {
        const attrs = attributes(tag);
        return PAGE_META.has(attrs.get('name') ?? attrs.get('property') ?? '') ? '' : tag;
      })
      .replace(startTags('link'), tag => {
        const attrs = attributes(tag);
        return attrs.get('rel') === 'canonical' || attrs.has('hreflang') ? '' : tag;
      })
      // The shell's generic FAQ is not what these pages show, and a page may carry only one FAQPage.
      .replace(SCRIPT, (block, body: string) => (/"@type"\s*:\s*"FAQPage"/.test(body) ? '' : block))
  );
}

/** Scoped to the pre-render, which React replaces on mount; no Tailwind classes exist yet at that point. */
const PRERENDER_STYLE = [
  '#seo-prerender{max-width:64rem;margin:0 auto;padding:1rem 1.25rem;color:#1f2937;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Devanagari",sans-serif}',
  '#seo-prerender a{color:#1d4ed8;text-decoration:underline}',
  '#seo-prerender h1{font-size:1.75rem;line-height:1.25;margin:.75rem 0}',
  '#seo-prerender h2{font-size:1.125rem;margin:1.25rem 0 .25rem}',
  '#seo-prerender p{margin:.25rem 0;white-space:pre-line}',
  '#seo-prerender ul{padding-left:1.25rem}',
  '#seo-prerender ol{display:flex;flex-wrap:wrap;gap:.5rem;list-style:none;padding:0;margin:0;font-size:.875rem}',
  '#seo-prerender article{border-bottom:1px solid #e5e7eb;padding-bottom:.5rem}',
].join('');

function headTags(page: SeoPage): string {
  const meta = (attr: 'name' | 'property', key: string, content: string) => `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;
  const alternate = (hreflang: string, href: string) => `<link rel="alternate" hreflang="${hreflang}" href="${escapeHtml(href)}" />`;
  return [
    `<title>${escapeHtml(page.title)}</title>`,
    meta('name', 'description', page.description),
    meta('name', 'robots', page.robots),
    `<link rel="canonical" href="${escapeHtml(page.canonical)}" />`,
    alternate('en', page.alternates.en),
    alternate('hi', page.alternates.hi),
    alternate('x-default', page.alternates.en),
    meta('property', 'og:title', page.title),
    meta('property', 'og:description', page.description),
    meta('property', 'og:url', page.canonical),
    meta('property', 'og:locale', page.lang === 'hi' ? 'hi_IN' : 'en_IN'),
    meta('property', 'og:locale:alternate', page.lang === 'hi' ? 'en_IN' : 'hi_IN'),
    meta('name', 'twitter:title', page.title),
    meta('name', 'twitter:description', page.description),
    meta('name', 'twitter:url', page.canonical),
    ...page.jsonLd.map(item => `<script type="application/ld+json">${scriptJson(item)}</script>`),
    `<style>${PRERENDER_STYLE}</style>`,
  ].join('\n    ');
}

const anchor = (link: SeoLink, text = link.label) => `<a href="${escapeHtml(link.path)}">${escapeHtml(text)}</a>`;

/** Breadcrumbs, H1, the jobs, the link clusters and the FAQ, as plain semantic HTML. */
function prerender({ page, intro, cards }: SeoBuild): string {
  const last = page.breadcrumbs.length - 1;
  const crumbs = page.breadcrumbs.map((crumb, i) => `<li>${i === last ? escapeHtml(crumb.label) : anchor(crumb)}</li>`).join('');
  return [
    '<div id="seo-prerender">',
    `<nav aria-label="Breadcrumb"><ol>${crumbs}</ol></nav>`,
    `<h1>${escapeHtml(page.h1)}</h1>`,
    ...intro.map(text => `<p>${escapeHtml(text)}</p>`),
    ...cards.map(card => `<article><h2>${anchor({ label: card.title, path: card.path })}</h2><p>${escapeHtml(card.line)}</p></article>`),
    ...page.clusters.map(cluster => {
      const items = cluster.links.map(link => `<li>${anchor(link, link.count === undefined ? link.label : `${link.label} (${formatNumber(link.count)})`)}</li>`);
      return `<nav><h2>${escapeHtml(cluster.title)}</h2><ul>${items.join('')}</ul></nav>`;
    }),
    ...page.faq.map(item => `<h2>${escapeHtml(item.q)}</h2><p>${escapeHtml(item.a)}</p>`),
    '</div>',
  ].join('');
}

/** The shell with this page's language, head tags (replacing the shell's own, never duplicating them) and pre-render. */
export function renderShell(shell: string, build: SeoBuild): string {
  const { page } = build;
  return withoutShellPageTags(shell)
    .replace(HTML_TAG, tag => {
      const lang = `lang="${page.lang}"`;
      return /\slang\s*=/i.test(tag) ? tag.replace(/\slang\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, () => ` ${lang}`) : tag.replace(/^<html/i, () => `<html ${lang}`);
    })
    .replace(/<\/head>/i, () => `  ${headTags(page)}\n  </head>`)
    .replace(ROOT, () => `<div id="root">${prerender(build)}</div>`);
}

// ---- robots.txt and sitemaps ----

const PRIVATE_PATHS = ['/api/', '/admin', '/worker/', '/employer/', '/auth/', '/account'];

export const robotsTxt = (origin: string) =>
  ['User-agent: *', 'Allow: /', ...PRIVATE_PATHS.map(path => `Disallow: ${path}`), '', `Sitemap: ${origin}/sitemap.xml`, ''].join('\n');

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';

export function sitemapIndex(locations: string[]): string {
  const entries = locations.map(loc => `  <sitemap><loc>${escapeHtml(loc)}</loc></sitemap>`);
  return [XML_HEAD, '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...entries, '</sitemapindex>', ''].join('\n');
}

export interface SitemapUrl {
  loc: string;
  lastmod?: string;
  /** Both language versions; x-default is the English one. */
  alternates?: { en: string; hi: string };
}

export function urlSet(urls: SitemapUrl[]): string {
  const link = (hreflang: string, href: string) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${escapeHtml(href)}"/>`;
  const entry = ({ loc, lastmod, alternates }: SitemapUrl) =>
    [
      '  <url>',
      `    <loc>${escapeHtml(loc)}</loc>`,
      ...(lastmod ? [`    <lastmod>${escapeHtml(lastmod)}</lastmod>`] : []),
      ...(alternates ? [link('en', alternates.en), link('hi', alternates.hi), link('x-default', alternates.en)] : []),
      '  </url>',
    ].join('\n');
  return [
    XML_HEAD,
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls.map(entry),
    '</urlset>',
    '',
  ].join('\n');
}
