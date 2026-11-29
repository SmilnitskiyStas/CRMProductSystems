#!/usr/bin/env bash
# Credentials via systemd EnvironmentFile, never source an application .env.
set -euo pipefail
umask 077
: "${RESTIC_REPOSITORY:?}"
: "${RESTIC_PASSWORD_FILE:?}"
: "${RESTIC_CACERT:?}"
exec 9>/run/agrusystems-file-backup.lock
flock -n 9 || exit 1
# Exit 3 (incomplete source files) is failure; do not turn it into a successful backup.
restic backup --quiet --tag shelfguard-files --files-from /etc/agrusystems/shelfguard/files.list
# Read back the successful remote snapshot. A local success timestamp is not evidence.
restic snapshots --json --latest 1 --tag shelfguard-files > /var/lib/agrusystems/files-snapshots.json.tmp
mv /var/lib/agrusystems/files-snapshots.json.tmp /var/lib/agrusystems/files-snapshots.json
