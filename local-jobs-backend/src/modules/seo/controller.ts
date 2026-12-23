import type { Request, Response } from 'express';
import { ok } from '../../platform/http/respond';
import { renderShell } from './html';
import type { SeoTarget } from './paths';
import type { SeoPageQuery } from './schemas';
import * as service from './service';

export async function page(req: Request<object, unknown, unknown, SeoPageQuery>, res: Response): Promise<void> {
  ok(res, await service.pageAt(req.query.path));
}

/** The shell filled in with the page, under the page's own status (404 for an unknown city, category or job). */
export async function html(shell: string, target: SeoTarget, req: Request, res: Response): Promise<void> {
  let build: service.SeoBuild;
  try {
    build = await service.build(target);
  } catch (err) {
    // The app still runs from the plain shell; 503 asks a crawler to come back instead of indexing it.
    req.log?.error({ err }, 'SEO page failed; sent the plain shell');
    res.status(503).type('html').set('Cache-Control', 'no-store').send(shell);
    return;
  }
  res.status(build.page.status).type('html').set('Cache-Control', 'no-cache').send(renderShell(shell, build));
}

export function robots(_req: Request, res: Response): void {
  res.type('text/plain; charset=utf-8').set('Cache-Control', 'public, max-age=3600').send(service.robots());
}

export async function sitemap(req: Request, res: Response): Promise<void> {
  const xml = await service.sitemap(req.path);
  if (xml === null) {
    res.status(404).set('Cache-Control', 'no-store').end();
    return;
  }
  res.type('application/xml; charset=utf-8').set('Cache-Control', 'public, max-age=900').send(xml);
}
