/**
 * Wiring only: middleware order, module routers and the error handler.
 */
import compression from 'compression';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { initFirebase } from './platform/auth/firebase';
import { allowedOrigins, config } from './platform/config';
import { errorHandler, notFoundHandler } from './platform/http/error-handler';
import { AUTH_PATHS, createRateLimiters, REFRESH_PATH, UPLOAD_PATHS } from './platform/http/rate-limits';
import { mountSite } from './platform/http/site';
import { httpLogger } from './platform/logger';
import { accountRoutes } from './modules/account/routes';
import { adminRoutes } from './modules/admin/routes';
import { applicationRoutes } from './modules/applications/routes';
import { authRoutes } from './modules/auth/routes';
import { billingRoutes } from './modules/billing/routes';
import { cityRoutes } from './modules/cities/routes';
import { documentRoutes } from './modules/documents/routes';
import { employerRoutes } from './modules/employers/routes';
import { healthRoutes } from './modules/health/routes';
import { interviewRoutes } from './modules/interviews/routes';
import { jobAlertRoutes } from './modules/job-alerts/routes';
import { jobRoutes } from './modules/jobs/routes';
import { matchingRoutes } from './modules/matching/routes';
import { notificationRoutes } from './modules/notifications/routes';
import { paymentRoutes, paymentWebhookRoutes } from './modules/payments/routes';
import { publicRoutes } from './modules/public/routes';
import { reportRoutes } from './modules/reports/routes';
import { reviewRoutes } from './modules/reviews/routes';
import { seoRoutes, seoSite } from './modules/seo/routes';
import { subscriptionRoutes } from './modules/subscriptions/routes';
import { templateRoutes } from './modules/templates/routes';
import { unlockRoutes } from './modules/unlocks/routes';
import { verificationRoutes } from './modules/verification/routes';
import { workerRoutes } from './modules/workers/routes';

const moduleRoutes = [
  authRoutes,
  workerRoutes,
  employerRoutes,
  jobRoutes,
  matchingRoutes,
  templateRoutes,
  applicationRoutes,
  interviewRoutes,
  paymentRoutes,
  subscriptionRoutes,
  notificationRoutes,
  reportRoutes,
  reviewRoutes,
  unlockRoutes,
  jobAlertRoutes,
  documentRoutes,
  cityRoutes,
  publicRoutes,
  seoRoutes,
  accountRoutes,
  verificationRoutes,
  adminRoutes,
  billingRoutes,
];

export function createApp(): Express {
  initFirebase();
  const limits = createRateLimiters();
  const app = express();

  // Railway terminates TLS in one proxy hop; this makes req.ip the client address.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(httpLogger);
  app.use(helmet());
  app.use(compression());
  app.use(cors({ origin: allowedOrigins(), credentials: true }));
  // The web app (same origin), ahead of every rate limiter; /api, /health and /ready pass straight through.
  mountSite(app, {
    dir: config.SITE_DIR,
    siteHost: config.SITE_HOST,
    production: config.NODE_ENV === 'production',
    authEmulatorHost: config.FIREBASE_AUTH_EMULATOR_HOST,
    // SEO pages and sitemaps query the database, so unlike the site's files they count against the per-IP limit.
    pages: shell => seoSite(shell, limits.global),
  });

  // /health stays unlimited for the platform's probe; /ready runs a query, so it shares the per-IP bucket.
  app.use('/ready', limits.global);
  app.use(healthRoutes);
  app.use(limits.global);
  app.use(REFRESH_PATH, limits.refreshIp);
  app.use(AUTH_PATHS, limits.authIp);
  app.use(paymentWebhookRoutes);

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(AUTH_PATHS, limits.auth);
  app.use(REFRESH_PATH, limits.refresh);
  app.use(UPLOAD_PATHS, limits.uploads);
  app.use(limits.writes);
  app.use(moduleRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export default createApp();
