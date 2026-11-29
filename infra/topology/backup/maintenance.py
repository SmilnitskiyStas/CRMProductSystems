"""Run on DATA (transitional S3) or BACKUP. Requires explicit protected configuration."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from topology import compose_command, capture


def backup_command(role, env_file, kind):
    service = "postgres" if role == "data" else "repository"
    return compose_command(role, env_file) + ["exec", "-T", "--user", "postgres", service, "pgbackrest", "--stanza=shelfguard", f"--type={kind}", "backup"]


def assess(archiver, info, files_snapshot, now):
    """No writes and no raw SQL/errors/URLs in monitoring output. All ages are UTC seconds."""
    failures = []
    if not archiver.get("archive_mode") or archiver.get("archive_timeout_seconds", 0) not in range(1, 301):
        failures.append("WAL archiving not configured for the 15-minute RPO")
    # A ready segment can contain commits up to archive_timeout older than its mtime.
    pending_age = archiver.get("oldest_ready_seconds", 0)
    lag = pending_age + archiver.get("archive_timeout_seconds", 300) if pending_age else 0
    if lag >= 600:
        failures.append("WAL archive backlog exceeds 10 minutes" if lag < 900 else "WAL RPO breached")
    if archiver.get("failure_after_success"):
        failures.append("WAL archiver has a failure after its latest success")
    if archiver.get("pending_outbox_seconds", 0) >= 600:
        failures.append("Critical notification outbox pending for 10 minutes")
    completed = [b.get("timestamp", {}).get("stop", 0) for stanza in info for b in stanza.get("backup", [])]
    if not completed or now - max(completed) > 26 * 3600:
        failures.append("No completed database backup within 26 hours")
    if completed and max(completed) > now + 60:
        failures.append("Database backup timestamp is in the future")
    if not files_snapshot or now - files_snapshot > 600:
        failures.append("File backup freshness exceeds 10 minutes")
    if files_snapshot > now + 60:
        failures.append("File backup timestamp is in the future")
    return failures


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["backup", "monitor", "protect"])
    p.add_argument("--role", choices=["data", "backup"], default="backup")
    p.add_argument("--env-file", default="/etc/agrusystems/shelfguard/backup.env")
    p.add_argument("--archiver-json", type=Path)
    p.add_argument("--files-snapshot-json", type=Path)
    args = p.parse_args()
    if args.action == "backup":
        kind = "full" if datetime.now(timezone.utc).weekday() == 6 else "diff"
        capture(backup_command(args.role, args.env_file, kind))
        print("Database backup completed")
    elif args.action == "monitor":
        if not args.archiver_json or not args.files_snapshot_json:
            raise ValueError("Monitoring requires DATA archiver and APP restic snapshot JSON")
        cmd = compose_command(args.role, args.env_file)
        service = "postgres" if args.role == "data" else "repository"
        info = json.loads(capture(cmd + ["exec", "-T", "--user", "postgres", service, "pgbackrest", "--stanza=shelfguard", "--output=json", "info"]))
        # Input contains the most recent successful REMOTE restic snapshot time, not a local timer touch.
        snapshot = json.loads(args.files_snapshot_json.read_text())
        archiver = json.loads(args.archiver_json.read_text())
        now = datetime.now(timezone.utc).timestamp()
        observed = archiver.get("observed_at", 0)
        if not observed or now - observed > 120 or observed > now + 60:
            raise ValueError("DATA monitoring sample missing, stale, or from the future")
        failures = assess(archiver, info, snapshot.get("timestamp", 0), now)
        print(json.dumps({"healthy": not failures, "failures": failures}))
        return int(bool(failures))
    else:
        if os.geteuid() != 0:
            raise ValueError("Protected snapshots must be created by BACKUP root")
        source = Path("/srv/agrusystems/live").resolve(strict=True)
        protected = Path("/srv/agrusystems/protected").resolve(strict=True)
        if source == protected or source in protected.parents or protected in source.parents:
            raise ValueError("Protected snapshots must be outside the writable live repository")
        if protected.stat().st_uid != 0 or protected.stat().st_mode & 0o077:
            raise ValueError("Protected directory must be root-owned with mode 0700")
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        # No recursive copy, delete or automatic expiry. Root-only retention is an operator task.
        capture(["btrfs", "subvolume", "snapshot", "-r", str(source), str(protected / stamp)])
        print("Read-only repository snapshot created")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, json.JSONDecodeError):
        print("Backup operation failed; inspect protected configuration/logs", file=sys.stderr)
        sys.exit(1)
