# Load tests

`browse.js` ramps to 200 virtual users on the public read paths: the job list by city, keyword search and city autocomplete. The thresholds are a failure rate under 1% and a p95 under 500, 700 and 300 ms respectively.

**Run it only against staging**, a separate Railway environment with its own PostgreSQL loaded with realistic data. Never run it against production.

```bash
# Staging API: raise the per-IP limit for the run, because all virtual users share one IP
#   RATE_LIMIT_GLOBAL_PER_MIN=100000   (put it back afterwards)
docker run --rm -i -e API_URL=https://<staging-api-host> grafana/k6 run - < loadtest/browse.js
```

**What to watch during the run:**
- Railway CPU and memory for the API and PostgreSQL.
- `pg_stat_statements`, if it's enabled, for the slowest queries.
- Sentry, for errors.

**If p95 fails:**
1. Check with `EXPLAIN ANALYZE` that the job list and search use their indexes (trigram for keywords, `idx_jobs_*`).
2. Then raise `DATABASE_POOL_MAX`.
3. Then add an API replica. Rate limits and the user-status cache are per instance, so read the replica notes in the backend README first.
