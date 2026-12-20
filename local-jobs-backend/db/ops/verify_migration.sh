#!/usr/bin/env bash
# Checks for the Supabase -> Railway data move (db/ops/MIGRATE_FROM_SUPABASE.md).
#
#   verify_migration.sh columns <SOURCE_URL> <TARGET_URL>   before the restore
#   verify_migration.sh data    <SOURCE_URL> <TARGET_URL>   after the restore and dbmate up
#   verify_migration.sh indexes <TARGET_URL>                after any deploy: no index left INVALID
#
# SOURCE_URL is the old database (read only; nothing is written to it).
# TARGET_URL is the new database, connected as its owner.
# Prints PASS / WARN / FAIL lines and exits 1 if anything FAILed.
set -euo pipefail

mode="${1:-}"; SRC="${2:-}"; DST="${3:-}"
# `indexes` needs only the target.
if [ "$mode" = "indexes" ] && [ -n "$SRC" ] && [ -z "$DST" ]; then DST="$SRC"; SRC=""; fi
if [ -z "$mode" ] || [ -z "$DST" ] || { [ "$mode" != "indexes" ] && [ -z "$SRC" ]; }; then
  echo "usage: $0 columns|data SOURCE_URL TARGET_URL  |  $0 indexes TARGET_URL" >&2
  exit 2
fi

failures=0
q() { psql "$1" -X -q -tA -v ON_ERROR_STOP=1 -c "$2"; }
pass() { echo "PASS  $*"; }
warn() { echo "WARN  $*"; }
fail() { echo "FAIL  $*"; failures=$((failures + 1)); }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

columns_sql="SELECT table_name || '.' || column_name FROM information_schema.columns
             WHERE table_schema = 'public' ORDER BY 1"

check_columns() {
  # Every source column must exist in the target, or COPY fails on restore.
  q "$SRC" "$columns_sql" > "$tmp/src_cols"
  q "$DST" "$columns_sql" > "$tmp/dst_cols"
  missing="$(comm -23 "$tmp/src_cols" "$tmp/dst_cols")"
  if [ -z "$missing" ]; then
    pass "all $(wc -l < "$tmp/src_cols" | tr -d ' ') source columns exist in the target"
  else
    fail "source columns missing from the target (add them to the baseline before restoring):"
    echo "$missing" | sed 's/^/        /'
  fi
}

check_row_counts() {
  for t in $(q "$SRC" "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1"); do
    src_n=$(q "$SRC" "SELECT count(*) FROM public.\"$t\"")
    dst_n=$(q "$DST" "SELECT count(*) FROM public.\"$t\"")
    removed=$(q "$DST" "SELECT count(*) FROM migration_audit.removed_rows WHERE table_name = '$t'")
    if [ "$dst_n" -eq $((src_n - removed)) ]; then
      note=""; [ "$removed" -gt 0 ] && note=" ($removed duplicate rows merged)"
      pass "rows $t: source $src_n, target $dst_n$note"
    else
      fail "rows $t: source $src_n, target $dst_n, expected $((src_n - removed))"
    fi
  done
}

same_on_both() {
  local label="$1" sql="$2" a b
  a=$(q "$SRC" "$sql"); b=$(q "$DST" "$sql")
  if [ "$a" = "$b" ]; then pass "$label: $a"; else fail "$label: source $a, target $b"; fi
}

check_vocabularies() {
  while IFS='|' read -r tbl col allowed; do
    bad=$(q "$DST" "SELECT count(*) FROM public.$tbl WHERE $col IS NULL OR $col NOT IN ($allowed)")
    if [ "$bad" -eq 0 ]; then pass "$tbl.$col canonical"; else fail "$tbl.$col has $bad non-canonical rows"; fi
  done <<'EOF'
users|role|'worker','employer','admin'
worker_profiles|verification_status|'pending','approved','rejected'
employer_profiles|verification_status|'pending','approved','rejected'
jobs|status|'draft','open','closed','filled','cancelled'
applications|status|'pending','shortlisted','hired','rejected','withdrawn'
connections|status|'pending','approved','rejected'
credit_transactions|status|'pending','completed','failed'
subscriptions|status|'pending','active','cancelled','expired'
scheduled_interviews|status|'scheduled','completed','cancelled','no-show'
reports|status|'pending','investigating','reviewed','resolved','dismissed'
EOF
  changed=$(q "$DST" "SELECT count(*) FROM migration_audit.normalized_values")
  pass "normalized values logged in migration_audit.normalized_values: $changed"
}

check_ledger() {
  mismatched=$(q "$DST" "
    SELECT string_agg(c.employer_id || ' balance ' || c.credits_remaining || ' ledger ' || COALESCE(l.total, 0), '; ')
      FROM public.credits c
      LEFT JOIN (SELECT employer_id, sum(delta) AS total FROM public.credit_ledger GROUP BY 1) l USING (employer_id)
     WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = c.employer_id)
       AND c.credits_remaining <> COALESCE(l.total, 0)")
  employers=$(q "$DST" "SELECT count(*) FROM public.credits c WHERE EXISTS (SELECT 1 FROM public.users u WHERE u.id = c.employer_id)")
  if [ -z "$mismatched" ]; then pass "credits equal ledger sum for all $employers employers"; else fail "credits differ from ledger: $mismatched"; fi
  orphans=$(q "$DST" "SELECT count(*) FROM public.credits c WHERE NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = c.employer_id)")
  [ "$orphans" -eq 0 ] || warn "$orphans credits row(s) belong to no user (no ledger row; see 'Orphans' in the runbook)"
}

check_foreign_keys() {
  q "$DST" "SELECT conname FROM pg_constraint WHERE contype = 'f' AND NOT convalidated
             AND connamespace = 'public'::regnamespace ORDER BY 1" > "$tmp/nv"
  if [ ! -s "$tmp/nv" ]; then
    pass "every foreign key is validated"
  else
    while read -r c; do
      n=$(q "$DST" "SELECT orphan_count FROM migration_audit.orphans WHERE constraint_name = '$c' ORDER BY id DESC LIMIT 1")
      warn "foreign key $c left NOT VALID (${n:-?} orphan rows); see 'Orphans' in the runbook"
    done < "$tmp/nv"
  fi
}

check_aadhaar() {
  digits="regexp_replace(aadhaar_number, '[^0-9]', '', 'g')"
  src_full=$(q "$SRC" "SELECT count(*) FROM public.worker_profiles WHERE aadhaar_number IS NOT NULL")
  dst_full=$(q "$DST" "SELECT count(*) FROM public.worker_profiles WHERE aadhaar_number IS NOT NULL")
  masked=$(q "$DST" "SELECT count(*) FROM public.schema_migrations WHERE version = '20261219000600'")
  if [ "$masked" -eq 0 ]; then
    if [ "$dst_full" -eq "$src_full" ]; then
      warn "Aadhaar mask not applied yet: $dst_full full numbers still stored (waiting for owner approval)"
    else
      fail "Aadhaar numbers changed without the mask migration: source $src_full, target $dst_full"
    fi
    return
  fi
  [ "$dst_full" -eq 0 ] && pass "no full Aadhaar number left in the target" || fail "$dst_full full Aadhaar numbers left after masking"
  q "$SRC" "SELECT user_id || ':' || right($digits, 4) FROM public.worker_profiles
             WHERE aadhaar_number IS NOT NULL AND length($digits) >= 4 ORDER BY 1" > "$tmp/src_last4"
  q "$DST" "SELECT user_id || ':' || aadhaar_last4 FROM public.worker_profiles
             WHERE aadhaar_last4 IS NOT NULL ORDER BY 1" > "$tmp/dst_last4"
  if cmp -s "$tmp/src_last4" "$tmp/dst_last4"; then
    pass "aadhaar_last4 matches the last four digits for $(wc -l < "$tmp/src_last4" | tr -d ' ') workers"
  else
    fail "aadhaar_last4 does not match the source numbers"
  fi
}

check_indexes() {
  # A CREATE INDEX CONCURRENTLY that failed part way leaves an INVALID index that IF NOT EXISTS then skips for ever, and
  # the planner never uses it. Each concurrent index has a repair migration after it; this is the check that it worked.
  invalid=$(q "$DST" "SELECT string_agg(c.relname, ', ' ORDER BY c.relname) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                       WHERE NOT i.indisvalid AND c.relnamespace = 'public'::regnamespace")
  if [ -z "$invalid" ]; then
    pass "every index is valid"
  else
    fail "INVALID indexes (a failed concurrent build): $invalid. For each: DROP INDEX CONCURRENTLY <name>; then run the CREATE INDEX CONCURRENTLY from its migration again"
  fi
}

case "$mode" in
  indexes)
    check_indexes
    ;;
  columns)
    check_columns
    ;;
  data)
    echo "Applied migrations: $(q "$DST" "SELECT string_agg(version, ' ' ORDER BY version) FROM public.schema_migrations")"
    check_row_counts
    same_on_both "completed payments (count, credits, amount)" \
      "SELECT count(*) || ', ' || COALESCE(sum(credits), 0) || ', ' || COALESCE(sum(amount), 0) FROM public.credit_transactions WHERE status = 'completed'"
    same_on_both "jobs counters (applications, views)" \
      "SELECT COALESCE(sum(applications_count), 0) || ', ' || COALESCE(sum(views_count), 0) FROM public.jobs"
    same_on_both "average ratings" \
      "SELECT COALESCE(sum(average_rating), 0) || ', ' || COALESCE(sum(total_ratings), 0) FROM public.worker_profiles"
    check_vocabularies
    check_ledger
    check_foreign_keys
    check_aadhaar
    check_indexes
    ;;
  *)
    echo "unknown mode: $mode" >&2; exit 2
    ;;
esac

if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed"
  exit 1
fi
echo "all checks passed"
