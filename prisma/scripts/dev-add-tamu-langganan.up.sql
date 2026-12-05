-- Local scratch-only development schema change; do not apply automatically.

\if :{?confirm_db_host}
\else
  \echo 'ERROR: Missing required confirm_db_host.'
  \q 1
\endif

\if :{?confirm_db_name}
\else
  \echo 'ERROR: Missing required confirm_db_name.'
  \q 1
\endif

SELECT (
  btrim(:'confirm_db_host') <> ''
  AND btrim(:'HOST') <> ''
  AND btrim(:'confirm_db_host') = btrim(:'HOST')
  AND btrim(:'confirm_db_name') = current_database()
  AND position('scratch' IN lower(current_database())) > 0
) AS dev_schema_guard_ok
\gset

\if :dev_schema_guard_ok
  \echo 'Scratch host and database guard passed.'
\else
  \echo 'ERROR: Dev schema change requires matching host and database confirmations and a database name containing scratch.'
  \q 1
\endif

BEGIN;

ALTER TABLE "Guest"
  ADD COLUMN "tamuLangganan" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
