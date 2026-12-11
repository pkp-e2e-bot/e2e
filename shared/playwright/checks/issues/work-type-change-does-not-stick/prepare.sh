#!/usr/bin/env bash
# pkp-lib#12387 (docs/issues/pkp-lib-12387-work-type-change-does-not-stick.md): the walk's
# precondition, an OMP press upgraded from 3.2.0 data. PKP's own OMP `stable-3_2_0` dataset
# (pkp/datasets omp/stable-3_2_0/pgsql, written by OMP 3.2.0's code) is upgraded by the
# stable-3_4_0 checkout, then by the line walked. Nothing is written by hand: every row the
# walk meets is the dataset's or an upgrade's.
#
#   shared/playwright/checks/issues/work-type-change-does-not-stick/prepare.sh build [n]
#       once: the 3.2.0 dataset → dataset fleet n (default 2) of stable-3_4_0, upgraded there
#       (php tools/upgrade.php upgrade on 3.4), dumped to $WORK/via-3_4/omp/upgraded/pgsql
#   [PKP_E2E_LINE=stable-3_5_0] …/prepare.sh load [n]
#       before each walk: that dump → dataset fleet n of main (or the line), upgraded there
#       (the reset runs the app's own upgrade). The fleet's server keeps running.
#
# Run each under the slot's lock: bin/app-lock.sh shared omp -- … (a fix trial: exclusive).
# The pkp/datasets clone (checkouts/datasets, npm run fetch-datasets) is read, never changed.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../../../.." && pwd)
cd "$root"
cmd=${1:?build | load}; n=${2:-2}
WORK=${WORK:-.reports/issues/pkp-lib-12387-data}
mkdir -p "$WORK"
rel() { echo "../../../$1"; }   # dataset.js joins checkouts/datasets/<app>/<branch>/pgsql

case "$cmd" in
build)
  rm -rf "$WORK/src" "$WORK/via-3_4"
  mkdir -p "$WORK/src"
  git -C checkouts/datasets archive HEAD omp/stable-3_2_0/pgsql | tar -x -C "$WORK/src"
  src=$WORK/src/omp/stable-3_2_0/pgsql
  # The 2021 dump creates the public schema and plpgsql itself; the loader's database already
  # holds both (as pkp's loaddb.sh, which drops the schema first): those statements only go.
  sed -i -e '/^CREATE SCHEMA public;$/d' -e '/^ALTER SCHEMA public OWNER TO postgres;$/d' \
         -e '/^COMMENT ON SCHEMA public IS/d' -e '/^GRANT ALL ON SCHEMA public TO PUBLIC;$/d' \
         -e '/^CREATE EXTENSION IF NOT EXISTS plpgsql WITH SCHEMA pg_catalog;$/d' \
         -e '/^COMMENT ON EXTENSION plpgsql IS/d' "$src/database.sql"
  PKP_E2E_LINE=stable-3_4_0 PKP_E2E_DATASET_BRANCH=$(rel "$WORK/src/omp/stable-3_2_0") \
    npm run -s reset:omp -- --dataset "$n"
  cfg=checkouts/stable-3_4_0/omp/config.test.ds$n.inc.php
  ini() { awk -v k="$1" -F' *= *' '/^\[database\]/{d=1;next} /^\[/{d=0} d && $1==k {gsub(/"/,"",$2); print $2; exit}' "$cfg"; }
  out=$WORK/via-3_4/omp/upgraded/pgsql
  mkdir -p "$out"
  PGPASSWORD=$(ini password) pg_dump --no-owner --no-privileges -h "$(ini host)" -U "$(ini username)" "$(ini name)" > "$out/database.sql"
  cp "$src/config.inc.php" "$out/config.inc.php"
  cp -a checkouts/stable-3_4_0/files/omp-test-ds$n "$out/files"
  cp -a checkouts/stable-3_4_0/omp/public-ds$n "$out/public"
  echo "prepare: $out holds the 3.2.0 dataset upgraded by stable-3_4_0 (log .reports/datasets/upgrade-stable-3_4_0-omp-ds$n.log)"
  ;;
load)
  [ -f "$WORK/via-3_4/omp/upgraded/pgsql/database.sql" ] || { echo "prepare: run '$0 build' first" >&2; exit 1; }
  PKP_E2E_DATASET_BRANCH=$(rel "$WORK/via-3_4/omp/upgraded") npm run -s reset:omp -- --dataset "$n"
  ;;
*) echo "usage: $0 build|load [n]" >&2; exit 1;;
esac
