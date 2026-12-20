# syntax=docker/dockerfile:1
# One service: the API, the background worker and the built web app in one Node process (server.ts).
# The site is served from /app/public by platform/http/site.ts on the same origin as /api.
# Railway builds this from the repo root (railway.json); `npm run db:migrate` runs as the pre-deploy step.

# --- Web app ---------------------------------------------------------------------------------------------------
FROM node:22-slim AS web
WORKDIR /web
COPY local-jobs-platform/package.json local-jobs-platform/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY local-jobs-platform/ ./
# Railway passes service variables with these names as build arguments. All are optional: the API is
# same-origin, so there is no VITE_API_URL to set.
ARG VITE_BASE_PATH=/
ARG VITE_SITE_URL
ARG VITE_FIREBASE_VAPID_KEY
# Optional crash reporting; the release is the deployed commit, so reports name the exact build.
ARG VITE_SENTRY_DSN
# Where a suspended person can reach support; either may be left empty.
ARG VITE_SUPPORT_PHONE
ARG VITE_SUPPORT_EMAIL
ARG RAILWAY_GIT_COMMIT_SHA
# Firebase web config. Optional: src/config/firebase.ts has defaults for the current project.
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_MEASUREMENT_ID
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET \
    VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID \
    VITE_FIREBASE_MEASUREMENT_ID=$VITE_FIREBASE_MEASUREMENT_ID
ENV VITE_BASE_PATH=$VITE_BASE_PATH VITE_SITE_URL=$VITE_SITE_URL \
    VITE_FIREBASE_VAPID_KEY=$VITE_FIREBASE_VAPID_KEY VITE_SENTRY_DSN=$VITE_SENTRY_DSN VITE_RELEASE=$RAILWAY_GIT_COMMIT_SHA \
    VITE_SUPPORT_PHONE=$VITE_SUPPORT_PHONE VITE_SUPPORT_EMAIL=$VITE_SUPPORT_EMAIL
RUN npm run build

# --- API build -------------------------------------------------------------------------------------------------
FROM node:22-slim AS api
WORKDIR /api
COPY local-jobs-backend/package.json local-jobs-backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY local-jobs-backend/tsconfig.json ./
COPY local-jobs-backend/src ./src
# Compiles src/ and copies the invoice fonts into dist/platform/invoices/fonts.
RUN npm run build

# --- Runtime ---------------------------------------------------------------------------------------------------
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node local-jobs-backend/package.json local-jobs-backend/package-lock.json ./
# Production dependencies only; dbmate is one of them, for the pre-deploy `npm run db:migrate`.
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --chown=node:node local-jobs-backend/db/migrations ./db/migrations
# `npm run db:migrate` runs this wrapper (lock_timeout on MIGRATION_DATABASE_URL, then dbmate on db/migrations).
COPY --chown=node:node local-jobs-backend/db/migrate.cjs ./db/migrate.cjs
COPY --chown=node:node --from=api /api/dist ./dist
COPY --chown=node:node --from=web /web/dist ./public
USER node
# Railway sets PORT; the server listens on every interface.
CMD ["node", "dist/server.js"]
