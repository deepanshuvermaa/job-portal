import { Router, type RequestHandler } from 'express';
import { wrap } from '../../platform/http/respond';
import { validate } from '../../platform/http/validate';
import * as controller from './controller';
import { parseSeoPath } from './paths';
import { seoPageQuery } from './schemas';

export const seoRoutes = Router();

seoRoutes.get('/api/public/seo/page', validate({ query: seoPageQuery }), wrap(controller.page));

const noLimit: RequestHandler = (_req, _res, next) => next();

/**
 * The site paths the server renders itself, for mountSite (GET and HEAD only): robots.txt, the sitemaps and the SEO
 * pages, which are the shell filled in. Every other path falls through to the static files and the plain shell.
 * `limit` guards the paths that query the database.
 */
export function seoSite(shell: string, limit: RequestHandler = noLimit): Router {
  const site = Router({ caseSensitive: true, strict: true });
  site.get('/robots.txt', controller.robots);
  site.get(['/sitemap.xml', /^\/sitemaps\/(?:pages|jobs-[1-9]\d{0,5})\.xml$/], limit, wrap(controller.sitemap));
  site.get('*', (req, res, next) => {
    const target = parseSeoPath(req.path);
    if (!target) return next();
    limit(req, res, (err?: unknown) => (err ? next(err) : controller.html(shell, target, req, res).catch(next)));
  });
  return site;
}
