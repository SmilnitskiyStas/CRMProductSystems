"""Exercise generated nginx config and forwarded-header trust in an isolated container."""
import argparse
from pathlib import Path
import sys
import tempfile
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from topology import render_gateway
from smoke_backup import run


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--image", default="nginx:1.28-alpine")
    a = p.parse_args()
    source = (Path(__file__).resolve().parents[2] / "gateway/nginx.conf").read_text(encoding="utf-8")
    for trusted, expected in [(["192.0.2.10/32"], "127.0.0.1|http"), (["127.0.0.1/32"], "198.51.100.20|https")]:
        name = "agru-gateway-smoke-" + uuid.uuid4().hex[:10]
        with tempfile.TemporaryDirectory(prefix="agru-gateway-smoke-") as folder:
            config = Path(folder) / "nginx.conf"
            rendered = render_gateway(source, trusted)
            rendered = rendered.replace("        location = /gateway-health {", '        location = /probe { return 200 "$client_ip|$fwd_proto"; }\n        location = /gateway-health {')
            config.write_text(rendered, encoding="utf-8", newline="\n")
            try:
                run(["run", "-d", "--name", name, "-v", str(config) + ":/etc/nginx/nginx.conf:ro", a.image])
                run(["exec", name, "nginx", "-t"])
                response = run(["exec", name, "wget", "-qO-", "--header", "X-Forwarded-For: 203.0.113.99, 198.51.100.20", "--header", "X-Forwarded-Proto: https", "http://127.0.0.1/probe"]).stdout.strip()
                if response != expected: raise RuntimeError("Forwarded header trust boundary failed: " + response)
            finally:
                run(["rm", "-f", name], check=False)
    print("PASS: nginx config, untrusted XFF/proto rejection, trusted right-to-left proxy resolution")


if __name__ == "__main__": main()
