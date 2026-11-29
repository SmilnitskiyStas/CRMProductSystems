"""Optional operator-configured JSON webhook; no secret-bearing error output."""
import json
import os
import sys
import urllib.request

url = os.environ.get("ALERT_WEBHOOK_URL")
if not url or not url.startswith("https://"):
    print("ALERT_WEBHOOK_URL must be configured as HTTPS; monitoring alert not delivered", file=sys.stderr)
    sys.exit(1)
try:
    request = urllib.request.Request(url, data=json.dumps({"text": "AgruSystems infrastructure check failed. Inspect protected systemd journal."}).encode(), headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(request, timeout=10) as response:
        if response.status >= 300: raise ValueError()
except Exception:
    print("Infrastructure alert delivery failed", file=sys.stderr)
    sys.exit(1)
