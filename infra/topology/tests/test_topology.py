import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "backup"))
from topology import compose_command, render_gateway, validate
from maintenance import assess, backup_command
from monitoring import host_failures


class PolicyTests(unittest.TestCase):
    def test_docker_firewall_filters_only_original_direction(self):
        # Reply packets retain the original DNAT tuple; filtering both directions breaks allowed clients.
        for path in (HERE / "network").glob("*.nft.example"):
            for line in path.read_text().splitlines():
                if "ct status dnat" in line:
                    self.assertIn("ct direction original meta l4proto tcp", line)

    def test_proxy_spoofing_is_removed_without_changing_routing_or_private_routes(self):
        source = (HERE.parent / "gateway/nginx.conf").read_text(encoding="utf-8")
        rendered = render_gateway(source, ["10.20.30.0/24", "127.0.0.1/32"])
        self.assertNotIn("$proxy_add_x_forwarded_for", rendered)
        self.assertNotIn("map $http_x_forwarded_for", rendered)
        self.assertIn("real_ip_recursive on", rendered)
        self.assertIn('"1:https" https', rendered)
        for line in source.splitlines():
            if "proxy_pass" in line or "location " in line:
                self.assertIn(line, rendered)
        for network in ["0.0.0.0/0", "::/0", "10.1.1.1; return 200"]:
            with self.assertRaises(ValueError): render_gateway(source, [network])

    def test_backup_lag_detects_failure_idle_and_expired_copies(self):
        now = 1000000
        good = {"archive_mode": True, "archive_timeout_seconds": 300, "oldest_ready_seconds": 0, "failure_after_success": False}
        info = [{"backup": [{"timestamp": {"stop": now - 3600}}]}]
        self.assertEqual(assess(good, info, now - 60, now), [])
        self.assertTrue(assess({**good, "oldest_ready_seconds": 601}, info, now, now))
        self.assertIn("WAL RPO breached", assess({**good, "oldest_ready_seconds": 901}, info, now, now))
        self.assertTrue(assess(good, [], now - 901, now))
        self.assertTrue(assess({**good, "archive_mode": False}, info, now, now))
        self.assertIn("WAL RPO breached", assess({**good, "oldest_ready_seconds": 600}, info, now, now))
        self.assertTrue(assess(good, info, now + 120, now))
        self.assertTrue(assess({**good, "pending_outbox_seconds": 601}, info, now, now))
        self.assertTrue(host_failures("APP", {"available_ram_percent": 19, "free_disk_percent": 24, "cpu_high_seconds": 900}))

    def test_commands_never_build_or_stop_other_services(self):
        self.assertIn("compose.backup.yml", " ".join(backup_command("backup", "/tmp/test.env", "full")))
        self.assertIn("repository", backup_command("backup", "/tmp/test.env", "full"))
        self.assertIn("postgres", backup_command("data", "/tmp/test.env", "diff"))
        with self.assertRaises(ValueError): compose_command("data", "/tmp/x", True)


class ComposeTests(unittest.TestCase):
    """Real Compose interpolation, with synthetic credentials only; no Docker daemon needed."""
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix="agru-topology-test-")
        cls.folder = Path(cls.temp.name)
        api = cls.folder / "api.env"
        api.write_text("ConnectionStrings__DefaultConnection=Host=data.internal;Database=shelfguard;Username=shelfguard_app;Password=SYNTHETIC;Maximum Pool Size=10;SSL Mode=VerifyFull;Root Certificate=/run/ca/ca.crt\n")
        worker = cls.folder / "worker.env"
        worker.write_text("DATABASE_URL=postgresql://shelfguard_worker:SYNTHETIC@data.internal/shelfguard\nREDIS_URL=redis://:SYNTHETIC@data.internal/0\nDATABASE_REQUIRE_TLS=true\nDATABASE_SSL_CA_FILE=/run/ca/ca.crt\n")
        cls.env = {
            "API_ENV_FILE": str(api), "WORKER_ENV_FILE": str(worker), "CA_DIRECTORY": str(cls.folder),
            "GATEWAY_CONFIG": str(cls.folder / "nginx.conf"), "APP_BIND_IP": "0.0.0.0", "DATABASE_NETWORK": "test_database",
            "PUBLIC_UPLOADS_VOLUME": "test_public", "PRIVATE_UPLOADS_VOLUME": "test_private", "MQTT_VOLUME": "test_mqtt",
            "REDIS_VOLUME": "test_redis", "REDIS_PASSWORD_FILE": str(cls.folder / "password"),
            "DATA_CONFIG_DIR": str(cls.folder), "TLS_DIRECTORY": str(cls.folder), "POSTGRES_PASSWORD_FILE": str(cls.folder / "password"),
            "PGDATA_VOLUME": "test_pgdata", "BACKUP_IP": "10.70.0.4", "DATA_BIND_IP": "10.70.0.3",
            "BACKUP_BIND_IP": "10.70.0.4", "DATA_IP": "10.70.0.3", "BACKUP_CONFIG_DIR": str(cls.folder),
            "BACKUP_REPOSITORY": str(cls.folder / "repo"), "FILES_REPOSITORY": str(cls.folder / "files"),
            "RESTIC_HTPASSWD_FILE": str(cls.folder / "htpasswd"), "REST_TLS_DIRECTORY": str(cls.folder),
        }
        for key in ["API_IMAGE", "WEB_IMAGE", "WORKER_IMAGE", "DATA_IMAGE"]: cls.env[key] = "example.invalid/test@sha256:" + "a" * 64
        cls.env_file = cls.folder / "compose.env"
        cls.env_file.write_text("\n".join(f'{k}={v.replace(chr(92), chr(47))}' for k, v in cls.env.items()) + "\n")

    @classmethod
    def tearDownClass(cls): cls.temp.cleanup()

    def resolve(self, role, local=False):
        result = subprocess.run(compose_command(role, self.env_file, local) + ["config", "--format", "json"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_all_roles_resolve_and_validate(self):
        for role, local in [("app", True), ("app", False), ("data", False), ("backup", False)]:
            with self.subTest(role=role, local=local):
                config = self.resolve(role, local)
                self.assertEqual(validate(config, role, 16384, 512, split=True), [])
                self.assertFalse(any("build" in service for service in config["services"].values()))

    def test_4gb_budget_is_rejected_and_tls_cannot_be_downgraded(self):
        config = self.resolve("app", True)
        self.assertTrue(any("RAM" in error for error in validate(config, "app", 4096, 512)))
        config["services"]["worker"]["environment"]["DATABASE_REQUIRE_TLS"] = "false"
        self.assertTrue(any("CA-verified" in error for error in validate(config, "app", 16384, split=True)))

    def test_private_data_bind_is_mandatory(self):
        config = self.resolve("data")
        config["services"]["postgres"]["ports"][0]["host_ip"] = "0.0.0.0"
        self.assertTrue(any("VPN bind" in error for error in validate(config, "data", 16384)))

    def test_mutable_images_and_public_worker_ports_are_rejected(self):
        config = self.resolve("app")
        config["services"]["worker"]["image"] = "example.invalid/worker:latest"
        config["services"]["worker"]["ports"] = [{"target": 5432, "host_ip": "0.0.0.0"}]
        errors = validate(config, "app", 16384)
        self.assertTrue(any("digest" in e for e in errors)); self.assertTrue(any("publish" in e for e in errors))


if __name__ == "__main__": unittest.main()
