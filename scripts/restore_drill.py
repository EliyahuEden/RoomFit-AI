"""Back up the local database, restore it into a scratch database, and prove they match.

A backup counts only once it has been restored. This runs the whole procedure
against the local compose database:

    python scripts/restore_drill.py            # dump, restore, compare, clean up
    python scripts/restore_drill.py --keep     # also keep the dump file

It uses pg_dump and pg_restore inside the compose `postgres` container, so
nothing needs installing. The dump is PostgreSQL's custom format, the same file
a production backup job would produce with `pg_dump --format=custom`.

Checks: every table has the same row count, the schema version (alembic) is the
same, and a checksum of every row of the core tables matches.
"""

import argparse
import subprocess
import sys
import time
from pathlib import Path

SERVICE = "postgres"
USER = "roomfit"
SOURCE = "roomfit"
SCRATCH = "roomfit_restore_drill"
# Content checksums of whole rows, in a fixed order, hashed inside PostgreSQL.
CHECKSUMMED = [
    "users",
    "identities",
    "projects",
    "scene_revisions",
    "proposals",
    "share_links",
    "photos",
]


def compose(*args: str, stdin: bytes | None = None) -> bytes:
    command = ["docker", "compose", "exec", "-T", SERVICE, *args]
    done = subprocess.run(command, input=stdin, capture_output=True, check=False)
    if done.returncode != 0:
        sys.exit(f"failed: {' '.join(args[:2])}\n{done.stderr.decode(errors='replace')}")
    return done.stdout


def sql(database: str, query: str) -> str:
    out = compose("psql", "-U", USER, "-d", database, "-At", "-v", "ON_ERROR_STOP=1", "-c", query)
    return out.decode().strip()


def fingerprint(database: str) -> dict[str, str]:
    tables = sql(
        database,
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    ).splitlines()
    result = {f"rows:{t}": sql(database, f'SELECT count(*) FROM "{t}"') for t in tables}
    result["schema_version"] = sql(database, "SELECT version_num FROM alembic_version")
    for table in CHECKSUMMED:
        if table in tables:
            result[f"md5:{table}"] = sql(
                database,
                f"SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) "
                f'FROM "{table}" t',
            )
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--keep", action="store_true", help="keep the dump in backups/")
    args = parser.parse_args()

    started = time.monotonic()
    dump = compose("pg_dump", "-U", USER, "-d", SOURCE, "--format=custom", "--no-owner")
    print(f"dumped {SOURCE}: {len(dump) / 1024:.0f} KiB")
    before = fingerprint(SOURCE)

    sql("postgres", f'DROP DATABASE IF EXISTS "{SCRATCH}"')
    sql("postgres", f'CREATE DATABASE "{SCRATCH}"')
    try:
        compose(
            "pg_restore", "-U", USER, "-d", SCRATCH, "--no-owner", "--exit-on-error", stdin=dump
        )
        after = fingerprint(SCRATCH)
    finally:
        sql("postgres", f'DROP DATABASE IF EXISTS "{SCRATCH}"')

    different = sorted(k for k in before.keys() | after.keys() if before.get(k) != after.get(k))
    if args.keep:
        folder = Path(__file__).parents[1] / "backups"
        folder.mkdir(exist_ok=True)
        path = folder / f"{SOURCE}-{time.strftime('%Y%m%dT%H%M%S')}.dump"
        path.write_bytes(dump)
        print(f"kept {path}")
    rows = sum(int(v) for k, v in before.items() if k.startswith("rows:"))
    print(f"compared {len(before)} checks over {rows} rows in {time.monotonic() - started:.1f} s")
    if different:
        sys.exit("RESTORE DOES NOT MATCH: " + ", ".join(different))
    print("restore matches the original")


if __name__ == "__main__":
    main()
