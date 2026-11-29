"""Opt-in deployment tooling. Never prints resolved Compose environments or secrets."""
from __future__ import annotations

import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent


def compose_command(role, env_file, local_redis=False):
    result = ["docker", "compose", "--env-file", str(Path(env_file).resolve()), "-f", str(HERE / f"compose.{role}.yml")]
    if local_redis:
        if role != "app":
            raise ValueError("Local Redis overlay is only valid for APP")
        result += ["-f", str(HERE / "compose.local-data.yml")]
    return result


def capture(command):
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        # Compose config errors and runtime inspect data can contain secret interpolation.
        raise ValueError("Command failed; inspect locally using restricted logs (output suppressed)")
    return result.stdout


def env_map(service):
    env = service.get("environment", {})
    return env if isinstance(env, dict) else dict(item.split("=", 1) for item in env if "=" in item)


def dotnet_connection(value):
    # Parse only deployment-controlled fields; passwords containing semicolons must be quoted.
    parts = re.findall(r'(?:^|;)\s*([^=;]+)=((?:"(?:[^"]|"")*"|\x27[^\x27]*\x27|[^;])*)', value)
    return {key.strip().lower(): val.strip().strip('"\x27') for key, val in parts}


def memory_bytes(value):
    # Compose versions serialize ByteSize as either an integer or a numeric string.
    if isinstance(value, (int, float)):
        return int(value)
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*([bkmg]?)b?", str(value).lower())
    if not match:
        return 0
    return int(float(match[1]) * {"": 1, "b": 1, "k": 1024, "m": 1024**2, "g": 1024**3}[match[2]])


def validate(config, role, memory_mb, external_memory_mb=0, split=False):
    errors = []
    services = config.get("services", {})
    if not services:
        return ["No services in resolved configuration"]
    total = external_memory_mb * 1024 * 1024
    for name, service in services.items():
        if service.get("build"):
            errors.append(f"{name}: production builds are forbidden")
        if service.get("network_mode") == "host" or service.get("privileged"):
            errors.append(f"{name}: host networking/privileged mode is forbidden")
        limit = memory_bytes(service.get("mem_limit", 0))
        if limit <= 0:
            errors.append(f"{name}: explicit memory limit required")
        else:
            total += limit
        if not service.get("cpus"):
            errors.append(f"{name}: explicit CPU limit required")
        if service.get("logging", {}).get("options", {}).get("max-size") != "10m":
            errors.append(f"{name}: bounded logs required")
        if name in {"api_core", "api_consumer", "api_provider", "worker", "web", "postgres", "archive_agent", "repository"}:
            if not re.fullmatch(r"[^\s]+@sha256:[a-f0-9]{64}", service.get("image", "")):
                errors.append(f"{name}: immutable CI image digest required")
        for port in service.get("ports", []):
            target, bind = int(port["target"]), port.get("host_ip", "0.0.0.0")
            if role == "app" and name not in {"gateway", "web"}:
                errors.append(f"{name}: internal APP service must not publish ports")
            if role in {"data", "backup"}:
                try:
                    address = ipaddress.ip_address(bind)
                    if not address.is_private or address.is_unspecified or address.is_loopback:
                        raise ValueError()
                except ValueError:
                    errors.append(f"{name}: port {target} requires a private VPN bind address")
    if memory_mb <= 0 or total > memory_mb * 1024 * 1024 * 0.75:
        errors.append("Container limits plus existing external workloads exceed 75% of host RAM")
    if role == "app":
        workers = env_map(services.get("worker", {}))
        for field in ("DATABASE_URL", "REDIS_URL"):
            if not workers.get(field):
                errors.append(f"worker: {field} required")
        if workers.get("API_BASE_URL") != "http://gateway" or workers.get("MQTT_URL") != "mqtt://mosquitto:1883":
            errors.append("worker: use Docker service names for API and MQTT")
        pool = 0
        for name in ("api_core", "api_consumer", "api_provider"):
            env = env_map(services.get(name, {}))
            connection = dotnet_connection(env.get("ConnectionStrings__DefaultConnection", ""))
            try:
                size = int(connection.get("maximum pool size", "0"))
                if not 1 <= size <= 25:
                    raise ValueError()
                pool += size
            except ValueError:
                errors.append(f"{name}: Maximum Pool Size must be explicitly set to 1..25")
            if env.get("Migrations__RunOnStartup", "false").lower() != "false":
                errors.append(f"{name}: use a separate rehearsed migration step")
            if split and (connection.get("ssl mode", "").lower() != "verifyfull" or not connection.get("root certificate")):
                errors.append(f"{name}: remote DATA requires VerifyFull and a root certificate")
        try:
            worker_pool = int(workers.get("DATABASE_POOL_MAX", "0"))
            if not 1 <= worker_pool <= 25:
                raise ValueError()
            if pool + worker_pool > 80:
                raise ValueError()
        except ValueError:
            errors.append("Connection pool budget exceeds 80 or worker pool is invalid")
        if split and (workers.get("DATABASE_REQUIRE_TLS") != "true" or not workers.get("DATABASE_SSL_CA_FILE")):
            errors.append("worker: remote DATA requires CA-verified TLS")
    return errors


def render_gateway(source, proxies):
    networks = [ipaddress.ip_network(value, strict=True) for value in proxies]
    if not networks or any(net.prefixlen == 0 for net in networks):
        raise ValueError("Explicit, reviewed proxy CIDRs required; wildcard trust forbidden")
    real_ip = "\n".join(f"    set_real_ip_from {net};" for net in networks)
    replacement = (real_ip + "\n    real_ip_header X-Forwarded-For;\n    real_ip_recursive on;\n"
                   "    map $remote_addr $client_ip { default $remote_addr; }\n"
                   "    geo $realip_remote_addr $edge_trusted {\n        default 0;\n" +
                   "\n".join(f"        {net} 1;" for net in networks) + "\n    }")
    result, count = re.subn(r"    map \$http_x_forwarded_for \$client_ip \{.*?\n    \}", lambda _: replacement, source, flags=re.S)
    if count != 1:
        raise ValueError("Source gateway format changed; review renderer before deployment")
    result = result.replace("$proxy_add_x_forwarded_for", "$remote_addr")
    result, count = re.subn(r"    map \$http_x_forwarded_proto \$fwd_proto \{.*?\n    \}",
        lambda _: '    map "$edge_trusted:$http_x_forwarded_proto" $fwd_proto {\n        default $scheme;\n        "1:https" https;\n        "1:http" http;\n    }', result, flags=re.S)
    if count != 1:
        raise ValueError("Source forwarding scheme map changed")
    return "# Generated from the current gateway; trust only reviewed ingress peers.\n" + result


def inventory():
    info = {"platform": sys.platform, "diskFreeMiB": shutil.disk_usage(HERE).free // 1048576}
    if Path("/proc/meminfo").exists():
        memory = dict(re.findall(r"^(MemTotal|MemAvailable):\s+(\d+)", Path("/proc/meminfo").read_text(), re.M))
        info.update({key + "MiB": int(value) // 1024 for key, value in memory.items()})
    print(json.dumps(info))
    # Intentionally no docker inspect environment, mounts containing secrets, or .env output.
    print(capture(["docker", "stats", "--no-stream", "--format", "{{.Name}} CPU={{.CPUPerc}} RAM={{.MemUsage}} PIDs={{.PIDs}} "]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("inventory")
    gateway = actions.add_parser("render-gateway")
    gateway.add_argument("--trusted-proxy", action="append", required=True)
    gateway.add_argument("--output", type=Path, required=True)
    for action in ("check", "deploy"):
        cmd = actions.add_parser(action)
        cmd.add_argument("--role", choices=["app", "data", "backup"], required=True)
        cmd.add_argument("--env-file", required=True)
        cmd.add_argument("--local-redis", action="store_true")
        cmd.add_argument("--split-data", action="store_true")
        cmd.add_argument("--memory-mb", type=int, required=True)
        cmd.add_argument("--external-memory-mb", type=int, required=True, help="Budget for existing workloads outside this Compose stack")
        if action == "deploy":
            cmd.add_argument("--readiness", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "inventory":
        return inventory()
    if args.action == "render-gateway":
        source = (HERE.parent / "gateway/nginx.conf").read_text(encoding="utf-8")
        # Exclusive create prevents clobbering an active gateway config.
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            output.write(render_gateway(source, args.trusted_proxy))
        return
    if args.external_memory_mb < 0:
        raise ValueError("External workload budget cannot be negative")
    command = compose_command(args.role, args.env_file, args.local_redis)
    config = json.loads(capture(command + ["config", "--format", "json"]))
    errors = validate(config, args.role, args.memory_mb, args.external_memory_mb, args.split_data)
    if errors:
        for error in errors:
            print("FAIL: " + error, file=sys.stderr)
        return 1
    print("PASS: topology policy checks (not proof of live network reachability or RLS)")
    if args.action == "deploy":
        if sys.platform != "linux":
            raise ValueError("Deploy only on the intended Linux host")
        actual = int(re.search(r"MemTotal:\s+(\d+)", Path("/proc/meminfo").read_text())[1]) // 1024
        if args.memory_mb > actual:
            raise ValueError("Declared host memory exceeds actual RAM")
        ready = json.loads(args.readiness.read_text())
        required = ["ingress_reviewed", "backup_restore_tested", "security_reviewed", "schema_current"]
        if args.role == "data":
            required += ["database_restored", "writers_stopped"]
        if any(ready.get(key) is not True for key in required):
            raise ValueError("Readiness evidence incomplete; see migration runbook")
        # No build, down, prune, orphan removal, or guessed rollback of a writable database.
        capture(command + ["pull", "--quiet"])
        capture(command + ["up", "-d", "--no-build", "--wait", "--wait-timeout", "180"])
        print("Deployment completed; run external and tenant acceptance checks")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, json.JSONDecodeError):
        print("ERROR: operation failed; verify configuration and restricted local logs. No credentials printed.", file=sys.stderr)
        sys.exit(1)
