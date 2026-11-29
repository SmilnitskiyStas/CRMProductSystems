"""Synthetic restic TLS backup/restore and append-only deletion rejection."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import tempfile
import time
import uuid

from smoke_backup import run


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--helper-image", default="agru-topology-data:test")
    p.add_argument("--server-image", default="restic/rest-server:0.14.0")
    p.add_argument("--client-image", default="restic/restic:0.18.0")
    a = p.parse_args()
    prefix = "agru-files-smoke-" + uuid.uuid4().hex[:10]
    network, server = prefix + "-net", prefix + "-server"
    volumes = [prefix + suffix for suffix in ["-tls", "-repo", "-source", "-restored"]]
    tls, repo, source, restored = volumes
    try:
        run(["network", "create", "--internal", network])
        for volume in volumes: run(["volume", "create", volume])
        run(["run", "--rm", "--entrypoint", "sh", "-v", tls + ":/tls", "-v", repo + ":/repo", "-v", source + ":/source", a.helper_image, "-ec",
             "openssl req -x509 -newkey rsa:2048 -nodes -keyout /tls/server.key -out /tls/server.crt -days 1 -subj /CN=backup.internal -addext subjectAltName=DNS:backup.internal >/dev/null 2>&1; chmod 600 /tls/server.key; chown -R 1000:1000 /tls /repo; printf 'synthetic receipt' > /source/receipt.txt"])
        with tempfile.TemporaryDirectory(prefix="agru-files-config-") as temp:
            htpasswd = Path(temp) / "htpasswd"
            # SHA1 is solely a synthetic test fixture; production instructions require bcrypt.
            htpasswd.write_text("shelfguard:{SHA}" + base64.b64encode(hashlib.sha1(b"synthetic-rest-password").digest()).decode() + "\n", newline="\n")
            run(["run", "-d", "--name", server, "--network", network, "--network-alias", "backup.internal", "--user", "1000:1000",
                 "-e", "OPTIONS=--append-only --private-repos --htpasswd-file /htpasswd --tls --tls-cert /tls/server.crt --tls-key /tls/server.key",
                 "-v", str(htpasswd) + ":/htpasswd:ro", "-v", tls + ":/tls:ro", "-v", repo + ":/data", a.server_image])
            client = ["run", "--rm", "--network", network, "-e", "RESTIC_REPOSITORY=rest:https://backup.internal:8000/shelfguard/",
                      "-e", "RESTIC_REST_USERNAME=shelfguard", "-e", "RESTIC_REST_PASSWORD=synthetic-rest-password", "-e", "RESTIC_PASSWORD=synthetic-encryption-password",
                      "-e", "RESTIC_CACERT=/tls/server.crt", "-v", tls + ":/tls:ro", "-v", source + ":/source:ro", "-v", restored + ":/restored", a.client_image]
            for _ in range(15):
                result = run(client + ["init"], check=False)
                if result.returncode == 0: break
                time.sleep(1)
            else: raise RuntimeError("Append-only TLS repository initialization failed: " + result.stderr[-1500:])
            run(client + ["backup", "--quiet", "--tag", "shelfguard-files", "/source"])
            snapshots = json.loads(run(client + ["snapshots", "--json"]).stdout)
            if len(snapshots) != 1: raise RuntimeError("Remote file snapshot missing")
            run(client + ["restore", "latest", "--target", "/restored"])
            receipt = run(["run", "--rm", "--entrypoint", "cat", "-v", restored + ":/restored:ro", a.helper_image, "/restored/source/receipt.txt"]).stdout
            if receipt != "synthetic receipt": raise RuntimeError("File backup restoration mismatch")
            deletion = run(client + ["forget", snapshots[0]["id"]], check=False)
            # restic 0.18 can return 0 for per-object removal failures; assert the HTTP boundary
            # and retained remote state rather than trusting a process exit status alone.
            if "403" not in deletion.stderr + deletion.stdout: raise RuntimeError("Append-only server did not reject deletion with HTTP 403")
            if len(json.loads(run(client + ["snapshots", "--json"]).stdout)) != 1: raise RuntimeError("File snapshot disappeared")
            print(json.dumps({"passed": True, "tlsFilesBackup": True, "restoredFile": True, "appDeletionRejected": True}))
    finally:
        if any(not name.startswith(prefix + "-") for name in [server, network, *volumes]): raise RuntimeError("Unsafe test cleanup target")
        run(["rm", "-f", server], check=False)
        for volume in reversed(volumes): run(["volume", "rm", volume], check=False)
        run(["network", "rm", network], check=False)


if __name__ == "__main__": main()
