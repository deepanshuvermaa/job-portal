# Incident runbook

Use this when something is wrong in production. Each section says first how to stop the damage, then how to fix it.

## The API is down or erroring

1. Check Railway: is `app` crash-looping? Read the last deploy log. (One service runs the site, the API and the worker, so all three are down together.)
   - A config error names the missing variable at boot, without its value.
2. Check `GET https://<domain>/health`, then `/ready`. A 503 on `/ready` means the database can't be reached; go to the next section.
3. If the last deploy caused it, redeploy the previous deployment (see DEPLOY.md, "Rollback").

## The database is unreachable or slow

- **Unreachable.** Check the status of the Railway `postgres` service and whether its volume is full.
- **Slow.**
  - Find long-running queries:
    ```sql
    SELECT pid, now() - query_start AS age, state, left(query, 120)
    FROM pg_stat_activity WHERE state <> 'idle' ORDER BY age DESC;
    ```
  - Statements time out at 10 seconds by design.
  - Cancel a runaway query with `SELECT pg_cancel_backend(<pid>);`.
- **Pool exhausted.** Raise `DATABASE_POOL_MAX` a little, or look for a request that holds a transaction open.

## Data damaged by a bad migration or a bug

1. Stop writes:
   - scale `app` to 0 (this stops the site, the API and the worker together), or put up a maintenance deploy.
2. Restore the Railway backup taken before the incident **into a new database**. Never restore over the live one.
3. Compare the two, then decide: copy the good rows back, or switch `DATABASE_URL` to the restored database.
4. Credits must always equal the ledger. This query returns the employers whose balance differs; it should return no rows:
   ```sql
   SELECT c.employer_id, c.credits_remaining, coalesce(l.total, 0) AS ledger_total
   FROM credits c
   LEFT JOIN (SELECT employer_id, sum(delta) AS total FROM credit_ledger GROUP BY employer_id) l
     ON l.employer_id = c.employer_id
   WHERE c.credits_remaining <> coalesce(l.total, 0);
   ```

## Payment problems

- **A customer paid but got no credits.**
  - `apply_payment` is idempotent. Find the order in the Razorpay dashboard.
  - Re-sending the webhook from Razorpay, or the user tapping "verify" again, completes the order once.
  - Never add credits by hand without a ledger row.
- **Suspected fraud or a gateway incident.**
  - Rotate `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in Razorpay and on Railway, then redeploy.
  - Purchases fail closed until the two match.

## A secret has leaked

1. Rotate it at its source: Firebase service account, Razorpay, Cloudinary, the WhatsApp or SMS provider, or a JWT secret.
2. Update the Railway variable and redeploy `app`.
3. **JWT secrets:** rotating `JWT_SECRET` and `JWT_REFRESH_SECRET` signs everyone out. That is the intended effect.
4. Check `admin_logs` and the provider's logs for misuse during the exposure window.

## Notifications aren't arriving (WhatsApp, push or SMS)

- Check `notification_outbox`:
  ```sql
  SELECT status, count(*) FROM notification_outbox
  WHERE created_at > now() - interval '1 hour' GROUP BY 1;
  ```
- **Many `pending`:** the worker isn't running. Check the `app` logs for "scheduler started", and that `RUN_WORKER` is not `false`.
- **Many `failed`:** read `last_error`. The usual causes are an expired WhatsApp token, an unapproved template, or SMS credit exhausted.
- **In-app notifications** are written even when every outside channel fails, so users still see them in the app.

## Abuse: a scam job or a harassing user

- Admin console → Reports, or User 360 → suspend.
- A suspended user's next request is refused within 60 seconds.
- Hold or close the job; workers who applied keep a record.
- Risky-phrase moderation holds new jobs automatically (`domain/moderation.ts`). Add new phrases there.

## An account deletion did not finish

`process-deletions` anonymises the account in the database first. It then deletes the person's Cloudinary files and their Firebase login, recording each step on the `users` row.

- **Find stuck accounts:**
  ```sql
  SELECT id, anonymised_at, erasure_assets_deleted_at, erasure_auth_deleted_at, erasure_failures, erasure_error
    FROM users
   WHERE anonymised_at IS NOT NULL
     AND (erasure_assets_deleted_at IS NULL OR erasure_auth_deleted_at IS NULL)
   ORDER BY erasure_failures DESC;
  ```
- **What the columns tell you:**
  - `erasure_error` holds the provider's last message, usually expired or missing `CLOUDINARY_*` or `FIREBASE_SERVICE_ACCOUNT` credentials on the `app` service.
  - A step with no error and no timestamp means the provider is not configured. The worker logs a warning on each run.
- **Fix:** repair the credentials. The next run retries every open step and never repeats a finished one.
- **Until the Firebase step finishes,** the same phone number cannot sign up again.

## After every incident

Write five lines in `docs/runbooks/incidents.log.md`:
- what happened;
- impact;
- detection time;
- fix;
- the follow-up that prevents it next time.
