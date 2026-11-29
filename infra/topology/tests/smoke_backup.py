"""Disposable real TLS + pgBackRest full/WAL restore test; never touches a production volume."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parents[1]


def run(args, *, check=True):
    result = subprocess.run(["docker", *args], capture_output=True, text=True, timeout=180)
    if check and result.returncode:
        # All data is synthetic, but avoid teaching scripts to print full container environments.
        raise RuntimeError(f"Docker {args[0]} failed: {result.stderr[-1800:]}")
    return result


def wait_query(container, query, expected=None):
    for _ in range(90):
        result = run(["exec", "--user", "postgres", container, "psql", "-XAt", "-U", "postgres", "-d", "shelfguard", "-c", query], check=False)
        if result.returncode == 0 and (expected is None or result.stdout.strip() == expected):
            return result.stdout.strip()
        time.sleep(1)
    logs = run(["logs", "--tail", "20", container], check=False)
    raise RuntimeError("Synthetic database did not become ready: " + logs.stderr[-1800:])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--image", required=True)
    p.add_argument("--worker-image", help="Also verify real node-postgres CA and hostname validation")
    args = p.parse_args()
    prefix = "agru-smoke-" + uuid.uuid4().hex[:10]
    network = prefix + "-net"
    containers = []
    volumes = [prefix + suffix for suffix in ["-pki", "-data-tls", "-backup-tls", "-pg", "-socket", "-repo", "-restored"]]
    pki, data_tls, backup_tls, pg, socket, repo, restored = volumes
    started = time.monotonic()
    try:
        run(["network", "create", "--internal", network])
        for volume in volumes: run(["volume", "create", volume])
        # Generate a test-only CA and separate node certificates. Private keys stay in Docker volumes.
        script = """set -eu
openssl req -x509 -newkey rsa:2048 -nodes -keyout /pki/ca.key -out /pki/ca.crt -days 1 -subj /CN=agru-test-ca >/dev/null 2>&1
for host in data backup; do
  openssl req -newkey rsa:2048 -nodes -keyout /$host/server.key -out /pki/$host.csr -subj /CN=$host.internal >/dev/null 2>&1
  printf 'subjectAltName=DNS:%s.internal\nextendedKeyUsage=serverAuth,clientAuth\n' "$host" > /pki/$host.ext
  openssl x509 -req -in /pki/$host.csr -CA /pki/ca.crt -CAkey /pki/ca.key -CAcreateserial -out /$host/server.crt -days 1 -extfile /pki/$host.ext >/dev/null 2>&1
  cp /pki/ca.crt /$host/ca.crt
  chmod 600 /$host/server.key
done
chown -R postgres:postgres /data /backup /repo /restored
"""
        run(["run", "--rm", "--entrypoint", "sh", "-v", pki + ":/pki", "-v", data_tls + ":/data", "-v", backup_tls + ":/backup", "-v", repo + ":/repo", "-v", restored + ":/restored", args.image, "-ec", script])
        with tempfile.TemporaryDirectory(prefix="agru-smoke-config-") as temp:
            folder = Path(temp)
            for mode in ["data", "repository"]:
                source = (HERE / f"backup/pgbackrest.{mode}.conf.example").read_text()
                source = source.replace("REPLACE_WITH_SEPARATE_BACKUP_ENCRYPTION_SECRET", "synthetic-backup-secret").replace("REPLACE_WITH_SAME_BACKUP_ENCRYPTION_SECRET_AS_DATA", "synthetic-backup-secret")
                (folder / f"{mode}.conf").write_text(source, newline="\n")
            mounts = lambda mode: ["-v", str(folder / f"{mode}.conf") + ":/etc/pgbackrest/pgbackrest.conf:ro"]
            postgres = prefix + "-postgres"
            containers.append(postgres)
            run(["run", "-d", "--name", postgres, "--network", network, "--network-alias", "data.internal", "--network-alias", "wrong.internal", "--memory", "512m",
                 "-e", "POSTGRES_PASSWORD=synthetic-only", "-e", "POSTGRES_DB=shelfguard",
                 "-v", pg + ":/var/lib/postgresql/data", "-v", socket + ":/var/run/postgresql", "-v", data_tls + ":/etc/postgresql/tls:ro",
                 *mounts("data"), args.image, "postgres", "-c", "ssl=on", "-c", "ssl_cert_file=/etc/postgresql/tls/server.crt", "-c", "ssl_key_file=/etc/postgresql/tls/server.key",
                 "-c", "archive_mode=on", "-c", "archive_timeout=300", "-c", "archive_command=pgbackrest --stanza=shelfguard archive-push %p"])
            wait_query(postgres, "SELECT 1", "1")
            agent = prefix + "-agent"
            containers.append(agent)
            run(["run", "-d", "--name", agent, "--network", "container:" + postgres, "--user", "postgres", "--entrypoint", "pgbackrest",
                 "-v", pg + ":/var/lib/postgresql/data:ro", "-v", socket + ":/var/run/postgresql", "-v", data_tls + ":/etc/postgresql/tls:ro", *mounts("data"), args.image, "server"])
            repository = prefix + "-repository"
            containers.append(repository)
            run(["run", "-d", "--name", repository, "--network", network, "--network-alias", "backup.internal", "--user", "postgres", "--entrypoint", "pgbackrest",
                 "-v", repo + ":/var/lib/pgbackrest", "-v", backup_tls + ":/etc/postgresql/tls:ro", *mounts("repository"), args.image, "server"])
            for _ in range(30):
                result = run(["exec", "--user", "postgres", repository, "pgbackrest", "--stanza=shelfguard", "stanza-create"], check=False)
                if result.returncode == 0: break
                time.sleep(1)
            else: raise RuntimeError("Mutually authenticated repository stanza creation failed: " + result.stderr[-1800:])
            # Verified PostgreSQL hostname and CA, with a negative hostname case.
            secure = ["exec", "-e", "PGPASSWORD=synthetic-only", postgres, "psql", "-XAt", "postgresql://postgres@data.internal/shelfguard?sslmode=verify-full&sslrootcert=/etc/postgresql/tls/ca.crt", "-c", "SELECT 1"]
            if run(secure).stdout.strip() != "1": raise RuntimeError("Verified PostgreSQL TLS failed")
            bad = secure.copy(); bad[-3] = bad[-3].replace("data.internal", "localhost")
            if run(bad, check=False).returncode == 0: raise RuntimeError("TLS hostname mismatch was accepted")
            if args.worker_image:
                node_test = """const {Client}=require('pg'); const {databaseOptions}=require('./dist/connection-options');
(async()=>{const good=new Client(databaseOptions()); await good.connect(); await good.query('SELECT 1'); await good.end();
const bad=new Client(databaseOptions({...process.env,DATABASE_URL:process.env.DATABASE_URL.replace('data.internal','wrong.internal')}));
let rejected=false; try{await bad.connect();}catch(e){rejected=e.code==='ERR_TLS_CERT_ALTNAME_INVALID';}finally{await bad.end();}
if(!rejected)throw Error('node-postgres accepted wrong TLS hostname'); console.log('PASS: actual node-postgres verified TLS and hostname rejection');})().catch(e=>{console.error(e.code||e.message);process.exit(1)});"""
                run(["run", "--rm", "--network", network, "--entrypoint", "node", "-v", data_tls + ":/etc/postgresql/tls:ro",
                     "-e", "DATABASE_URL=postgresql://postgres:synthetic-only@data.internal/shelfguard?sslmode=verify-full", "-e", "DATABASE_REQUIRE_TLS=true",
                     "-e", "DATABASE_SSL_CA_FILE=/etc/postgresql/tls/ca.crt", args.worker_image, "-e", node_test])
            wait_query(postgres, "CREATE TABLE restore_probe (id int PRIMARY KEY); INSERT INTO restore_probe VALUES (1)")
            run(["exec", "--user", "postgres", repository, "pgbackrest", "--stanza=shelfguard", "check"])
            run(["exec", "--user", "postgres", repository, "pgbackrest", "--stanza=shelfguard", "--type=full", "backup"])
            wait_query(postgres, "INSERT INTO restore_probe VALUES (2); SELECT pg_switch_wal()")
            # check forces and waits for archiving; row 2 is newer than the full backup.
            run(["exec", "--user", "postgres", repository, "pgbackrest", "--stanza=shelfguard", "check"])
            run(["run", "--rm", "--network", network, "--user", "postgres", "--entrypoint", "pgbackrest", "-v", restored + ":/var/lib/postgresql/data",
                 "-v", data_tls + ":/etc/postgresql/tls:ro", *mounts("data"), args.image, "--stanza=shelfguard", "restore"])
            restored_container = prefix + "-restore"
            containers.append(restored_container)
            run(["run", "-d", "--name", restored_container, "--network", network, "--memory", "512m", "-v", restored + ":/var/lib/postgresql/data",
                 "-v", data_tls + ":/etc/postgresql/tls:ro", *mounts("data"), args.image, "postgres", "-c", "archive_mode=off"])
            wait_query(restored_container, "SELECT count(*) FROM restore_probe", "2")
            status = json.loads(run(["exec", "--user", "postgres", repository, "pgbackrest", "--stanza=shelfguard", "--output=json", "info"]).stdout)
            if not status[0].get("backup"): raise RuntimeError("No completed backup recorded")
            print(json.dumps({"passed": True, "verifiedTLS": True, "hostnameMismatchRejected": True, "nodePostgresVerified": bool(args.worker_image), "mutualTLSRepository": True, "restoredRows": 2, "walReplayRequired": True, "elapsedSeconds": round(time.monotonic() - started, 1)}))
    finally:
        # Delete only exact resources generated by this invocation, never broad prune/filter operations.
        if any(not name.startswith(prefix + "-") for name in containers + volumes): raise RuntimeError("Unsafe test cleanup target")
        for container in reversed(containers): run(["rm", "-f", container], check=False)
        for volume in reversed(volumes): run(["volume", "rm", volume], check=False)
        run(["network", "rm", network], check=False)


if __name__ == "__main__": main()
