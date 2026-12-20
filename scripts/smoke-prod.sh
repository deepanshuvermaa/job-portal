#!/usr/bin/env bash
# Read-only smoke test of a deployed LocalJobs service: the site, the API and /health on one origin.
# Uses curl only and changes nothing.
#
#   scripts/smoke-prod.sh https://example.com
#
# Optional environment:
#   SMOKE_WWW      set to 0 to skip the www-to-apex redirect check.
#   SMOKE_SITE_URL the public address the build was made for (VITE_SITE_URL), when it differs from <site-url>,
#                  e.g. testing an image locally. Used for the canonical, robots.txt and sitemap checks.
#
# Exit code is 0 only when every check passed; skipped checks are listed but do not fail the run.
set -u

if [ $# -ne 1 ]; then
  echo "usage: $0 <site-url>   (one service: the API is <site-url>/api)" >&2
  exit 2
fi
SITE="${1%/}"
# One service: the API, /health and /ready are on the site's own origin.
API="$SITE"
PUBLIC="${SMOKE_SITE_URL:-$SITE}"
PUBLIC="${PUBLIC%/}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

FAILS=0
pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); }
skip() { printf '  skip  %s\n' "$1"; }
section() { printf '\n%s\n' "$1"; }

# fetch <name> <curl args...>: headers to $TMP/<name>.h, body to $TMP/<name>.b, status in $STATUS.
fetch() {
  local name="$1"; shift
  STATUS="$(curl -sS --max-time 20 -D "$TMP/$name.h" -o "$TMP/$name.b" -w '%{http_code}' "$@" 2>"$TMP/$name.err")" || STATUS=000
}
# header <name> <header>: the last value of a response header, lower-cased name, trimmed.
header() {
  tr -d '\r' <"$TMP/$1.h" | grep -i "^$2:" | tail -n1 | sed -e 's/^[^:]*: *//'
}
has_header() { [ -n "$(header "$1" "$2")" ]; }

host_of() { printf '%s' "$1" | sed -E 's#^[a-z]+://([^/:]+).*#\1#'; }
SITE_HOST="$(host_of "$SITE")"

section "Addresses"
case "$SITE" in
  https://*) pass "site is https ($SITE)" ;;
  http://localhost*|http://127.0.0.1*) skip "site is plain http on a local address" ;;
  *) fail "site must be https, got $SITE" ;;
esac

section "API"
fetch health "$API/health"
if [ "$STATUS" = 200 ]; then pass "GET /health 200"; else fail "GET /health returned $STATUS"; fi
fetch ready "$API/ready"
if [ "$STATUS" = 200 ]; then pass "GET /ready 200 (database answers)"; else fail "GET /ready returned $STATUS"; fi
if has_header health x-powered-by; then fail "API leaks X-Powered-By"; else pass "no X-Powered-By header"; fi
if has_header health x-request-id; then pass "requests carry an X-Request-Id"; else fail "no X-Request-Id on /health"; fi

fetch nope "$API/api/does-not-exist-smoke"
case "$STATUS:$(header nope content-type)" in
  404:*json*) pass "an unknown /api path is a JSON 404, not the app shell" ;;
  *) fail "GET /api/does-not-exist-smoke returned $STATUS ($(header nope content-type))" ;;
esac

section "CORS (same origin: the app needs none)"
fetch evil -X OPTIONS "$API/api/billing/status" -H 'Origin: https://evil.invalid' -H 'Access-Control-Request-Method: GET'
if has_header evil access-control-allow-origin; then fail "a foreign origin is allowed by CORS"; else pass "a foreign origin is refused"; fi

section "Web: shell and security headers"
fetch root "$SITE/"
if [ "$STATUS" = 200 ]; then pass "GET / 200"; else fail "GET / returned $STATUS"; fi
grep -q 'id="root"' "$TMP/root.b" && pass "root serves the app shell" || fail "root does not contain the app shell"
grep -q '%VITE_' "$TMP/root.b" && fail "index.html still holds an unreplaced %VITE_ placeholder" || pass "no unreplaced build placeholders"
grep -q 'deepanshuverma' "$TMP/root.b" && fail "index.html names a hardcoded domain" || pass "no hardcoded domain in the shell"
grep -Fq "rel=\"canonical\" href=\"$PUBLIC/" "$TMP/root.b" && pass "canonical link points at $PUBLIC" || fail "canonical link does not point at $PUBLIC"
case "$(header root cache-control)" in *no-cache*) pass "shell is revalidated (Cache-Control no-cache)" ;; *) fail "shell Cache-Control is '$(header root cache-control)', expected no-cache" ;; esac
for h in strict-transport-security x-content-type-options x-frame-options referrer-policy content-security-policy permissions-policy; do
  if has_header root "$h"; then pass "header $h"; else fail "missing header $h"; fi
done
CSP="$(header root content-security-policy)"
case "$CSP" in *"connect-src 'self'"*) pass "CSP connect-src allows the same-origin API" ;; *) fail "CSP connect-src does not start with 'self'" ;; esac
case "$CSP" in *checkout.razorpay.com*) pass "CSP allows Razorpay checkout" ;; *) fail "CSP does not allow checkout.razorpay.com" ;; esac
case "$CSP" in *"frame-ancestors"*) pass "CSP has frame-ancestors" ;; *) fail "CSP has no frame-ancestors" ;; esac

section "Web: single-page-app routing"
fetch deep "$SITE/terms"
if [ "$STATUS" = 200 ] && grep -q 'id="root"' "$TMP/deep.b"; then pass "/terms returns the shell"; else fail "/terms returned $STATUS without the shell"; fi
fetch deep2 "$SITE/jobs/00000000-0000-0000-0000-000000000000"
if [ "$STATUS" = 200 ] && grep -q 'id="root"' "$TMP/deep2.b"; then pass "a deep link returns the shell"; else fail "a deep link returned $STATUS without the shell"; fi
case "$(header deep2 cache-control)" in *no-cache*) pass "deep links are revalidated" ;; *) fail "deep link Cache-Control is '$(header deep2 cache-control)'" ;; esac
fetch manifest "$SITE/site.webmanifest"
if [ "$STATUS" = 200 ] && grep -q '"start_url"' "$TMP/manifest.b"; then pass "/site.webmanifest served"; else fail "/site.webmanifest returned $STATUS"; fi
fetch sw "$SITE/sw.js"
if [ "$STATUS" = 200 ] && ! grep -q '__BUILD_ID__' "$TMP/sw.b"; then pass "/sw.js served with its build id stamped"; else fail "/sw.js returned $STATUS or still holds __BUILD_ID__"; fi
case "$(header sw cache-control)" in *no-cache*) pass "service worker is revalidated" ;; *) fail "sw.js Cache-Control is '$(header sw cache-control)', expected no-cache" ;; esac

section "Web: hashed assets"
ASSET="$(grep -Eo '/assets/[A-Za-z0-9._-]+\.js' "$TMP/root.b" | head -n1)"
if [ -z "$ASSET" ]; then
  fail "no /assets/*.js script found in the shell"
else
  fetch asset "$SITE$ASSET"
  if [ "$STATUS" = 200 ]; then pass "$ASSET 200"; else fail "$ASSET returned $STATUS"; fi
  case "$(header asset cache-control)" in
    *immutable*max-age=31536000*|*max-age=31536000*immutable*) pass "assets are immutable for a year" ;;
    *) fail "asset Cache-Control is '$(header asset cache-control)'" ;;
  esac
  fetch missing "$SITE/assets/does-not-exist-smoke.js"
  if [ "$STATUS" = 404 ]; then pass "a missing asset is a 404, never the app shell"; else fail "a missing asset returned $STATUS"; fi
  case "$(header missing cache-control)" in *no-store*) pass "the missing-asset 404 is not cached" ;; *) fail "missing asset Cache-Control is '$(header missing cache-control)', expected no-store" ;; esac
fi

section "Web: range requests (the landing video)"
fetch range -r 0-99 "$SITE/bgvideo.mp4"
case "$STATUS" in
  206) pass "/bgvideo.mp4 answers a byte range (206)" ;;
  404) skip "/bgvideo.mp4 is not in this build" ;;
  *) fail "a range request for /bgvideo.mp4 returned $STATUS, expected 206" ;;
esac

section "Web: robots and sitemap"
fetch robots "$SITE/robots.txt"
if [ "$STATUS" = 200 ] && grep -q "^Sitemap: $PUBLIC/sitemap.xml" "$TMP/robots.b"; then pass "robots.txt names $PUBLIC/sitemap.xml"; else fail "robots.txt ($STATUS) does not name $PUBLIC/sitemap.xml"; fi
grep -qi '^Disallow: /admin' "$TMP/robots.b" && pass "robots.txt keeps /admin out" || fail "robots.txt does not disallow /admin"
fetch sitemap "$SITE/sitemap.xml"
if [ "$STATUS" = 200 ] && grep -q '<urlset' "$TMP/sitemap.b"; then pass "sitemap.xml served"; else fail "sitemap.xml returned $STATUS"; fi
if grep -o '<loc>[^<]*</loc>' "$TMP/sitemap.b" | sed -e 's/<[^>]*>//g' | grep -qv "^$PUBLIC/"; then fail "sitemap lists URLs outside $PUBLIC"; else pass "every sitemap URL is on $PUBLIC"; fi

section "Web: www redirects to the apex"
case "$SITE_HOST" in
  localhost|127.0.0.1|*[0-9].[0-9]*.[0-9]*.[0-9]*|www.*) skip "no www check for $SITE_HOST" ;;
  *)
    if [ "${SMOKE_WWW:-1}" = 0 ]; then
      skip "SMOKE_WWW=0"
    else
      fetch www "https://www.$SITE_HOST/terms?x=1"
      if [ "$STATUS" = 000 ]; then
        fail "https://www.$SITE_HOST did not answer (is the www domain attached to the service, with its CNAME?)"
      elif [ "$STATUS" = 308 ] && [ "$(header www location)" = "$SITE/terms?x=1" ]; then
        pass "www answers 308 to $SITE/terms?x=1"
      else
        fail "www returned $STATUS, location '$(header www location)'"
      fi
    fi ;;
esac

section "Billing switch (lane P)"
fetch billing "$API/api/billing/status"
case "$STATUS" in
  404) skip "GET /api/billing/status is 404 (this build predates the payments switch)" ;;
  200)
    if grep -q '"employer_payments"' "$TMP/billing.b" && grep -q '"free_active_job_limit"' "$TMP/billing.b"; then pass "billing status has the public shape"; else fail "billing status body is not the expected shape"; fi
    case "$(header billing cache-control)" in *max-age=30*) pass "billing status is cacheable for 30 s" ;; *) fail "billing status Cache-Control is '$(header billing cache-control)'" ;; esac ;;
  *) fail "GET /api/billing/status returned $STATUS" ;;
esac

printf '\n'
if [ "$FAILS" -eq 0 ]; then
  echo "All checks passed."
  exit 0
fi
echo "$FAILS check(s) failed."
exit 1
