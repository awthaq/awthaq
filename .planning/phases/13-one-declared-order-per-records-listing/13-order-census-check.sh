#!/usr/bin/env bash
# Phase 13 order census cross-check (ORD-02). Adapted from 08-order-census-check.sh.
#
#   bash 13-order-census-check.sh [path-prefix]     default mode
#   bash 13-order-census-check.sh --end             end-state mode (13-10)
#
# CENSUS_DOC overrides the document (the mutation runs use a copy outside the repo).
#
# Default mode: every non-comment `ORDER BY` line under packages/*/src and examples/plugin-template/src (hit set A),
# every memory-sort line in packages/*/src/*Records.ts (B) and every sort line in the five store files outside the
# Records modules whose RecordsContract suites the read-ban reaches (C) must appear as `<file>:<line>` inside a table
# row of the census (a line starting with `|`; prose, including the recorded output of this script, does not count).
# It also checks that every *Records.ts module and each of the five files is named, that the stated
# `**Listing count:**` and `**Operation count:**` equal the rows (Kind `listing`; Kind `listing` or `outside`), that
# every `| ORD13-` row ends in a status matching `^adopt \(.+\)$` or `^exempt: .+$`, and that each of the 39
# `<Store>.<operation>` names is the Operation cell of an operation row.
# It prints `A=<n> B=<n> C=<n> rows=<n> listings=<n> operations=<n> missing=<n>` and exits 1 when missing is not 0.
# A path prefix (e.g. packages/organization/src/) narrows the hit sets and skips the whole-census checks.
#
# --end mode: no non-comment `Keyset.chronological` under packages/*/src or examples/*/src; no `localeCompare` in
# any *Records.ts; every non-comment hand-written listing `ORDER BY` line (one not directly followed by a template
# fragment, `ORDER BY ${`) and every `.sort(` or `toSorted(` line in the *Records.ts files and the five files must
# appear as a token in a row of the `## End state` table whose status starts `exempt: `, and every such row must cite
# a line that still matches (a stale row is an offender). Without that section every hand-written line is an offender.
# It prints `end: chronological=<n> localeCompare=<n> handwritten=<n> cited=<n> offenders=<n>` and exits 1 when
# chronological, localeCompare or offenders is not 0.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
DOC="${CENSUS_DOC:-.planning/phases/13-one-declared-order-per-records-listing/13-ORDER-CENSUS.md}"
MODE=default
if [ "${1:-}" = "--end" ]; then
  MODE=end
  shift
fi
PREFIX="${1:-}"
[ -f "$DOC" ] || { echo "no census document at $DOC" >&2; exit 2; }

NOT_COMMENT='^[^:]+:[0-9]+:[[:space:]]*(//|/\*|\*)'
SCOPE5="packages/organization/src/DomainClaims.ts packages/passkey/src/PasskeyCredentials.ts packages/two-factor/src/TwoFactorStore.ts packages/roles/src/RoleAssignments.ts examples/plugin-template/src/Template.ts"

# bash 3.2 (macOS) has no mapfile: read hits through a temp file per set.
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

has_token() { # $1 = basename, $2 = line number, $3 = file of table rows
  local base="${1//./\\.}"
  grep -qE "(^|[^A-Za-z0-9_.-])${base}:${2}([^0-9]|\$)" "$3"
}

# the last cell of a table row, trimmed
last_cell() { awk -F'|' '{ s = $(NF - 1); gsub(/^ +| +$/, "", s); print s }'; }

if [ "$MODE" = "end" ]; then
  CHRON=$(grep -rn "Keyset\.chronological" packages/*/src examples/*/src --include='*.ts' | grep -vcE "$NOT_COMMENT" || true)
  LOCALE=$(grep -rn "localeCompare" packages/*/src --include='*Records.ts' | grep -vcE "$NOT_COMMENT" || true)
  {
    grep -rn "ORDER BY" packages/*/src --include='*Records.ts' | grep -vE "$NOT_COMMENT" | grep -v 'ORDER BY \${' || true
    # shellcheck disable=SC2086
    grep -n "ORDER BY" $SCOPE5 /dev/null | grep -vE "$NOT_COMMENT" | grep -v 'ORDER BY \${' || true
    grep -rnE "\.sort\(|toSorted\(" packages/*/src --include='*Records.ts' | grep -vE "$NOT_COMMENT" || true
    # shellcheck disable=SC2086
    grep -nE "\.sort\(|toSorted\(" $SCOPE5 /dev/null | grep -vE "$NOT_COMMENT" || true
  } | sort -u >"$TMP/h"
  # the `## End state` rows whose status starts `exempt: `
  awk '/^## /{ inend = ($0 ~ /^## End state/) } inend && /^\|/' "$DOC" >"$TMP/endsec" || true
  : >"$TMP/endrows"
  while IFS= read -r row; do
    case "$(printf '%s\n' "$row" | last_cell)" in
      exempt:\ *) printf '%s\n' "$row" >>"$TMP/endrows" ;;
    esac
  done <"$TMP/endsec"
  HAND=$(wc -l <"$TMP/h" | tr -d ' ')
  CITED=0
  OFFENDERS=0
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    path="${hit%%:*}"
    rest="${hit#*:}"
    line="${rest%%:*}"
    if has_token "${path##*/}" "$line" "$TMP/endrows"; then
      CITED=$((CITED + 1))
    else
      echo "uncited ${path##*/}:${line}"
      OFFENDERS=$((OFFENDERS + 1))
    fi
  done <"$TMP/h"
  # a row that cites no line still in the hand-written set is stale
  while IFS= read -r row; do
    [ -n "$row" ] || continue
    live=0
    for token in $(printf '%s\n' "$row" | grep -oE '[A-Za-z0-9_.-]+\.ts:[0-9]+' || true); do
      if has_token "${token%%:*}" "${token##*:}" "$TMP/h"; then live=1; fi
    done
    [ "$live" -eq 1 ] || { echo "stale row: $(printf '%s\n' "$row" | cut -c1-100)"; OFFENDERS=$((OFFENDERS + 1)); }
  done <"$TMP/endrows"
  echo "end: chronological=${CHRON} localeCompare=${LOCALE} handwritten=${HAND} cited=${CITED} offenders=${OFFENDERS}"
  [ "$CHRON" -eq 0 ] && [ "$LOCALE" -eq 0 ] && [ "$OFFENDERS" -eq 0 ]
  exit $?
fi

grep -rn "ORDER BY" packages/*/src examples/plugin-template/src --include='*.ts' | grep -vE "$NOT_COMMENT" >"$TMP/a" || true
grep -rnE "chronological|\.sort\(|toSorted\(|localeCompare|Order\.(mapInput|combine|String|Number)|Keyset\.sorted|Keyset\.reverse" \
  packages/*/src --include='*Records.ts' | grep -vE "$NOT_COMMENT" >"$TMP/b" || true
# shellcheck disable=SC2086
grep -nE "\.sort\(|toSorted\(|localeCompare" $SCOPE5 /dev/null | grep -vE "$NOT_COMMENT" >"$TMP/c" || true

if [ -n "$PREFIX" ]; then
  for set in a b c; do
    awk -v p="$PREFIX" 'index($0, p) == 1' "$TMP/$set" >"$TMP/$set.f" || true
    mv "$TMP/$set.f" "$TMP/$set"
  done
fi

grep '^|' "$DOC" >"$TMP/rows" || true

A=$(wc -l <"$TMP/a" | tr -d ' ')
B=$(wc -l <"$TMP/b" | tr -d ' ')
C=$(wc -l <"$TMP/c" | tr -d ' ')
MISSING=0

while IFS= read -r hit; do
  path="${hit%%:*}"
  rest="${hit#*:}"
  line="${rest%%:*}"
  base="${path##*/}"
  if ! has_token "$base" "$line" "$TMP/rows"; then
    echo "missing ${base}:${line}"
    MISSING=$((MISSING + 1))
  fi
done < <(cat "$TMP/a" "$TMP/b" "$TMP/c" | sort -u)

ROWS=$(grep -cE '^\| ORD13-' "$DOC" || true)
LISTINGS=$(awk -F'|' '/^\| ORD13-/ { k = $3; gsub(/^ +| +$/, "", k); if (k == "listing") n++ } END { print n + 0 }' "$DOC")
OPERATIONS=$(awk -F'|' '/^\| ORD13-/ { k = $3; gsub(/^ +| +$/, "", k); if (k == "listing" || k == "outside") n++ } END { print n + 0 }' "$DOC")

if [ -z "$PREFIX" ]; then
  for f in packages/*/src/*Records.ts $SCOPE5; do
    if ! grep -qF "$(basename "$f")" "$DOC"; then
      echo "missing module $(basename "$f")"
      MISSING=$((MISSING + 1))
    fi
  done
  STATED=$(sed -nE 's/^\*\*Listing count:\*\* *([0-9]+).*/\1/p' "$DOC" | head -n 1)
  if [ -z "$STATED" ] || [ "$STATED" != "$LISTINGS" ]; then
    echo "listing count mismatch: stated=${STATED:-none} rows=${LISTINGS}"
    MISSING=$((MISSING + 1))
  fi
  STATED=$(sed -nE 's/^\*\*Operation count:\*\* *([0-9]+).*/\1/p' "$DOC" | head -n 1)
  if [ -z "$STATED" ] || [ "$STATED" != "$OPERATIONS" ]; then
    echo "operation count mismatch: stated=${STATED:-none} rows=${OPERATIONS}"
    MISSING=$((MISSING + 1))
  fi
  # every row of the document that carries an id ends in a well-formed status
  grep -E '^\| ORD13-' "$DOC" >"$TMP/idrows" || true
  while IFS= read -r row; do
    [ -n "$row" ] || continue
    status="$(printf '%s\n' "$row" | last_cell)"
    if ! printf '%s\n' "$status" | grep -qE '^(adopt \(.+\)|exempt: .+)$'; then
      id="$(printf '%s\n' "$row" | awk -F'|' '{ s = $2; gsub(/^ +| +$/, "", s); print s }')"
      echo "bad status ${id}: ${status}"
      MISSING=$((MISSING + 1))
    fi
  done <"$TMP/idrows"
  # each operation, as the Operation cell of a listing or outside row
  awk -F'|' '/^\| ORD13-/ { k = $3; gsub(/^ +| +$/, "", k); if (k == "listing" || k == "outside") { o = $4; gsub(/^ +| +$/, "", o); print o } }' "$DOC" >"$TMP/ops"
  for name in OrganizationRecords.listPage OrganizationRecords.listByIds MembershipRecords.listByOrganization \
    MembershipRecords.listByUser InvitationRecords.listByOrganization InvitationRecords.listByEmail \
    InvitationRecords.listByInviter OrgRoleRecords.listByOrganization TeamRecords.listTeamsByOrganization \
    TeamRecords.listTeamMembers TeamRecords.listTeamsByUser ConnectionRecords.listByOrganization \
    ImpersonationRecords.list ApiKeyClientRecords.listByOwner ApiKeyRecords.listByOwner DeviceClientRecords.list \
    DeviceGrantRecords.listByUser SigningKeyRecords.listVerifiable SamlRecords.listByOrganization \
    SamlRecords.listSpKeys SamlRecords.findSessions ScimRecords.listConnections ScimRecords.list \
    ScimRecords.linksOfResource WebhookRecords.listEndpoints WebhookRecords.listEnabledEndpoints \
    WebhookRecords.listDeliveries WebhookRecords.listBySubject TeamRecords.getAncestors TeamRecords.getDescendants \
    TeamRecords.getSubtree DomainClaims.routes DomainClaims.domainsOf PasskeyCredentials.listByUser \
    RoleAssignments.roleNames RoleAssignments.holders RoleAssignments.outside TwoFactorRecoveryCodes.listUnused \
    NoteRecords.listByOwner; do
    if ! grep -qxF "$name" "$TMP/ops"; then
      echo "missing operation $name"
      MISSING=$((MISSING + 1))
    fi
  done
fi

echo "A=${A} B=${B} C=${C} rows=${ROWS} listings=${LISTINGS} operations=${OPERATIONS} missing=${MISSING}"
[ "$MISSING" -eq 0 ]
