"""Private monitoring: forced SSH read probes, never a public diagnostics endpoint."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from topology import capture, compose_command
from maintenance import assess


def host_metrics():
    memory = {k: int(v) for k, v in re.findall(r"^(MemTotal|MemAvailable):\s+(\d+)", Path("/proc/meminfo").read_text(), re.M)}
    # Backup/Docker data may be on a dedicated filesystem rather than the OS root.
    disks = [os.statvfs(path) for path in ["/", "/var/lib/docker", "/srv/agrusystems/live"] if Path(path).exists()]
    fields = [int(n) for n in Path("/proc/stat").read_text().splitlines()[0].split()[1:9]]
    total, idle = sum(fields), fields[3] + fields[4]
    state_path = Path("/var/lib/agrusystems/cpu-monitor.json")
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    now = time.time()
    elapsed = total - state.get("total", total)
    busy = (100 * (1 - (idle - state.get("idle", idle)) / elapsed)) if elapsed > 0 else 0
    # Do not extrapolate a fifteen-minute sustained condition across a monitoring outage.
    high_since = state.get("high_since", now) if busy > 80 and now - state.get("observed", 0) < 120 else now
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps({"total": total, "idle": idle, "observed": now, "high_since": high_since}))
    return {"available_ram_percent": memory["MemAvailable"] * 100 / memory["MemTotal"], "free_disk_percent": min(disk.f_bavail * 100 / disk.f_blocks for disk in disks),
            "cpu_high_seconds": now - high_since if busy > 80 else 0}


def host_failures(name, metrics):
    failures = []
    if metrics.get("available_ram_percent", 0) < 20: failures.append(f"{name}: available RAM below 20%")
    if metrics.get("free_disk_percent", 0) < 25: failures.append(f"{name}: free disk below 25%")
    if metrics.get("cpu_high_seconds", 0) >= 900: failures.append(f"{name}: CPU above 80% for 15 minutes")
    return failures


def protected_failures(now):
    protected = Path("/srv/agrusystems/protected")
    if not protected.is_dir() or protected.stat().st_uid != 0 or protected.stat().st_mode & 0o077:
        return ["Protected snapshot directory missing or permissions unsafe"]
    snapshots = sorted(p for p in protected.iterdir() if p.is_dir() and re.fullmatch(r"\d{8}T\d{12}Z", p.name))
    if not snapshots:
        return ["No protected repository snapshot"]
    latest = snapshots[-1]
    stamp = datetime.strptime(latest.name, "%Y%m%dT%H%M%S%fZ").replace(tzinfo=timezone.utc).timestamp()
    if not 0 <= now - stamp <= 600:
        return ["Protected repository snapshot freshness exceeds 10 minutes"]
    if capture(["btrfs", "property", "get", "-ts", str(latest), "ro"]).strip() != "ro=true":
        return ["Repository historical snapshot is not read-only"]
    return []


def remote_probe(host, known_hosts):
    if not re.fullmatch(r"[a-z_][a-z0-9_-]*@[a-zA-Z0-9.-]+", host):
        raise ValueError("Invalid monitoring SSH host")
    return json.loads(capture(["ssh", "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "StrictHostKeyChecking=yes", "-o", f"UserKnownHostsFile={known_hosts}", host]))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["collect-app", "collect-data", "check"])
    p.add_argument("--env-file", default="/etc/agrusystems/shelfguard/data.env")
    p.add_argument("--config", type=Path, default=Path("/etc/agrusystems/shelfguard/monitoring.json"))
    a = p.parse_args()
    now = time.time()
    if a.action == "collect-app":
        snapshots = json.loads(Path("/var/lib/agrusystems/files-snapshots.json").read_text())
        timestamp = max(datetime.fromisoformat(s["time"].replace("Z", "+00:00")).timestamp() for s in snapshots)
        print(json.dumps({"observed_at": now, "timestamp": timestamp, "metrics": host_metrics()}))
    elif a.action == "collect-data":
        sql = Path(__file__).with_name("archiver-status.sql").read_text()
        command = compose_command("data", a.env_file) + ["exec", "-T", "--user", "postgres", "postgres", "psql", "-XAt", "-U", "postgres", "-d", "postgres", "-c", sql]
        status = json.loads(capture(command))
        status["metrics"] = host_metrics()
        print(json.dumps(status))
    else:
        config = json.loads(a.config.read_text())
        data = remote_probe(config["data_probe"], config["known_hosts"])
        app = remote_probe(config["app_probe"], config["known_hosts"])
        for result in [data, app]:
            if not 0 <= now - result.get("observed_at", 0) <= 120:
                raise ValueError("Monitoring probe stale or from the future")
        cmd = compose_command("backup", config["backup_env_file"]) + ["exec", "-T", "--user", "postgres", "repository", "pgbackrest", "--stanza=shelfguard", "--output=json", "info"]
        failures = assess(data, json.loads(capture(cmd)), app["timestamp"], now)
        for name, metrics in [("APP", app["metrics"]), ("DATA", data["metrics"]), ("BACKUP", host_metrics())]:
            failures += host_failures(name, metrics)
        failures += protected_failures(now)
        print(json.dumps({"healthy": not failures, "failures": failures}))
        return int(bool(failures))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, KeyError, TypeError):
        print('{"healthy":false,"failures":["Monitoring collection failed"]}', file=sys.stderr)
        sys.exit(1)
