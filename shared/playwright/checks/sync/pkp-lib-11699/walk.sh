#!/bin/bash
# Kept walk for docs/issues/2026-11-09-pkp-lib-11699.md (spec U37 A37): a site upgraded from 3.5 keeps
# edit_tasks.status, which a fresh install of main lacks (I11702_ExtendTasks::up() calls
# Blueprint::removeColumn(), which sends no ALTER TABLE). The Steps are the upgrade and a column list,
# no screen reaches the fault; check.sh beside it is the sync's reproduction and stays as it is.
#
# Usage (repo root), on a dataset fleet of one's own:
#   shared/playwright/checks/sync/pkp-lib-11699/walk.sh <mode> <feature> <dataset n> <app> [<app>…]
# Modes:
#   steps  Steps 1-3: load the app's stable-3_5_0 default dataset into the main checkout, which runs
#          `php tools/upgrade.php upgrade` (fleet-prep with PKP_E2E_DATASET_BRANCH); list edit_tasks'
#          columns; then reload the fleet with main's default dataset (a fresh install of the tip)
#          and list them again. Fixed when both lists match and neither has `status`.
#          With PKP_E2E_LINE=stable-3_5_0 in front: the 3.5 dataset on the 3.5 code (no upgrade), which
#          shows whether 3.5 has an edit_tasks table at all.
#   nb     The neighbour check, alone: the same upgrade, then the whole schema against the fresh
#          install's (fleet.json schemaDiff), edit_tasks' rows against the 3.5 dataset's queries, and,
#          on screen, dbarnes opening the upgraded submission that holds a discussion (walk.js).
# Run under the slot's lock, e.g. bin/app-lock.sh shared ojs,omp,ops -- <this> steps issues-x 9 ojs omp ops
# PROBE_RUN (fix, nb-in, nb-out, r35) tags the screen records; PROBE_AGENT names the agent.
set -uo pipefail
mode=${1:?mode: steps|nb}; feature=${2:?feature}; n=${3:?dataset n}; shift 3
apps=("$@"); [ ${#apps[@]} -gt 0 ] || apps=(ojs omp ops)
here=$(cd "$(dirname "$0")" && pwd)
line=${PKP_E2E_LINE:-main}
export PGPASSWORD=${PGPASSWORD:-e2e}

db_of() { node -e "const f=require('./.reports/$feature/fleet.json');console.log(f.apps['$1'].db)"; }
q() { psql -X -h 127.0.0.1 -U e2e -d "$1" -tA -F ' | ' -c "$2"; }
cols() {
  local out
  out=$(q "$1" "select column_name, data_type, column_default, is_nullable from information_schema.columns where table_name='edit_tasks' order by ordinal_position")
  [ -n "$out" ] && echo "$out" || echo "(no edit_tasks table)"
}
prep() { # $1 app, $2 dataset branch ('' = the line's own)
  if [ -n "$2" ]; then
    PKP_E2E_DATASET_BRANCH=$2 npm run -s fleet-prep -- --feature "$feature" --dataset "$n" --reset --apps "$1" >/dev/null || return 1
  else
    npm run -s fleet-prep -- --feature "$feature" --dataset "$n" --reset --apps "$1" >/dev/null || return 1
  fi
  node -e "const a=require('./.reports/$feature/fleet.json').apps['$1'];console.log('loaded', a.versionLoaded, '-> code', a.versionCode, a.upgraded ? '(upgraded)' : '(no upgrade)', 'schemaDiff', JSON.stringify(a.schemaDiff))"
}

for app in "${apps[@]}"; do
  echo "=== $app ($line, $mode)"
  src=stable-3_5_0; [ "$line" = main ] || src=''
  prep "$app" "$src" || { echo "$app: fleet-prep failed"; continue; }
  db=$(db_of "$app")
  if [ "$mode" = steps ]; then
    echo "-- step 2, edit_tasks columns after the load${src:+ and upgrade from $src}:"; cols "$db"
    echo "-- status column: $(q "$db" "select count(*) from information_schema.columns where table_name='edit_tasks' and column_name='status'")"
    if [ "$line" = main ]; then
      prep "$app" '' || { echo "$app: fresh reload failed"; continue; }
      echo "-- step 3, edit_tasks columns on main's default dataset (fresh install):"; cols "$db"
      echo "-- status column: $(q "$db" "select count(*) from information_schema.columns where table_name='edit_tasks' and column_name='status'")"
    fi
  else
    src_db=$(node -e "const a=require('./.reports/$feature/fleet.json').apps['$app'];console.log(a.db.replace(/_test_ds/,'_test_3_5_ds'))")
    echo "-- edit_tasks rows after the upgrade: $(q "$db" "select count(*) from edit_tasks")"
    echo "-- queries rows in the 3.5 dataset (${src_db}, if loaded): $(q "$src_db" "select count(*) from queries" 2>/dev/null || echo unread)"
    echo "-- edit_tasks titles: $(q "$db" "select string_agg(coalesce(title,'(null)'), '; ') from edit_tasks")"
    PROBE_FEATURE=$feature node bin/probe.js "$app" "$here/walk.js"
  fi
done
