"""JustInk print agent.

Runs on the shop PC. Every 5 seconds it claims the next job from the backend and prints it:
USB mode through SumatraPDF, Wi-Fi mode as raw PJL+PDF to port 9100 on the LAN.
Python standard library only.

    python agent.py          run forever
    python agent.py --once   one poll, for testing
"""
import ipaddress
import json
import os
import secrets
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPOOL = Path(__file__).resolve().parent / ".agent_spool"
POLL_SECONDS = 5


def load_env(path=ROOT / ".env"):
    """Read KEY=value lines from the shared .env. Real environment variables win."""
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip())


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


class Api:
    def __init__(self, base, key):
        self.base = base.rstrip("/") + "/api/agent"
        self.key = key

    def call(self, method, path, body=None, raw=False):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("x-agent-key", self.key)
        if data is not None:
            req.add_header("content-type", "application/json")
        with urllib.request.urlopen(req, timeout=60) as res:
            payload = res.read()
        return payload if raw else json.loads(payload or b"null")

    def status(self, order_id):
        """Order status, or None if the server does not know the order."""
        try:
            return self.call("GET", f"/jobs/{order_id}/status")["status"]
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            raise


def is_private_lan(ip):
    try:
        a = ipaddress.IPv4Address(ip)
    except ValueError:
        return False
    return any(a in ipaddress.IPv4Network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def shred(path):
    """Overwrite with random bytes of the same size, then delete."""
    try:
        size = path.stat().st_size
        with open(path, "r+b") as f:
            f.write(secrets.token_bytes(size))
            f.flush()
            os.fsync(f.fileno())
        path.unlink()
    except FileNotFoundError:
        pass


def sumatra_args(exe, printer, settings, pdf_path):
    paper = {"A4": "A4", "A3": "A3", "Letter": "letter"}[settings["paperSize"]]
    opts = ",".join([
        "duplexlong" if settings["sides"] == "DOUBLE" else "simplex",
        "color" if settings["colorMode"] == "COLOR" else "monochrome",
        f"{int(settings['copies'])}x",
        f"paper={paper}",
    ])
    target = ["-print-to", printer] if printer else ["-print-to-default"]
    return [exe, *target, "-print-settings", opts, "-silent", str(pdf_path)]


def print_usb(job, pdf_path):
    exe = os.environ.get("SUMATRA_PDF_PATH") or r"C:\Program Files\SumatraPDF\SumatraPDF.exe"
    if not Path(exe).exists():
        raise RuntimeError(f"SumatraPDF not found at {exe}")
    args = sumatra_args(exe, os.environ.get("USB_PRINTER_NAME", "").strip(), job["settings"], pdf_path)
    done = subprocess.run(args, capture_output=True, timeout=300)
    if done.returncode != 0:
        raise RuntimeError(f"SumatraPDF exited with {done.returncode}: {done.stderr.decode(errors='replace')[:200]}")


def print_wifi(job, data):
    server = job.get("printer") or {}
    ip = server.get("ip") or os.environ.get("WIFI_PRINTER_IP", "")
    port = int(server.get("port") or os.environ.get("WIFI_PRINTER_PORT", 9100))
    if not is_private_lan(ip) or port not in (9100, 631):
        raise RuntimeError(f"Printer address {ip}:{port} is not a private LAN printer port")
    with socket.create_connection((ip, port), timeout=10) as s:
        s.settimeout(60)
        s.sendall(data)
        s.shutdown(socket.SHUT_WR)


def process_job(api, job):
    """Print one claimed job. Any failure after the claim is reported so it never sticks in PRINTING."""
    order_id = job["orderId"]
    mode = job.get("mode") or os.environ.get("CONNECTION_MODE", "USB")
    path = SPOOL / f"{order_id}.pdf"
    log(f"claimed {order_id} ({mode})")
    try:
        data = api.call("GET", f"/jobs/{order_id}/payload" + ("?format=pjl" if mode == "WIFI" else ""), raw=True)
        SPOOL.mkdir(exist_ok=True)
        path.write_bytes(data)
        if mode == "WIFI":
            print_wifi(job, data)
        else:
            print_usb(job, path)
        api.call("POST", f"/jobs/{order_id}/status", {"status": "SENT"})
        log(f"sent {order_id} to the printer; waiting for the owner to confirm")
    except Exception as e:  # noqa: BLE001 - every failure must be reported
        log(f"failed {order_id}: {e}")
        shred(path)
        try:
            api.call("POST", f"/jobs/{order_id}/status", {"status": "FAILED", "reason": str(e)[:300]})
        except Exception as report_error:  # noqa: BLE001
            log(f"could not report failure for {order_id}: {report_error}")


def reconcile(api):
    """Wipe spooled files whose order is finished, expired or unknown to the server."""
    if not SPOOL.exists():
        return
    for path in SPOOL.iterdir():
        if not path.is_file():
            continue
        order_id = path.stem
        try:
            status = api.status(order_id) if order_id.startswith("JIK-") else None
        except Exception as e:  # noqa: BLE001 - server unreachable: keep the file, try later
            log(f"could not check {order_id}: {e}")
            continue
        if status != "PRINTING":  # finished, expired, failed or unknown
            shred(path)
            log(f"wiped spool file for {order_id} ({status or 'unknown'})")


def poll(api):
    reconcile(api)
    job = api.call("POST", "/claim-next")["job"]
    if job:
        process_job(api, job)


def main():
    load_env()
    key = os.environ.get("AGENT_API_KEY", "")
    if not key:
        sys.exit("Set AGENT_API_KEY in the .env file at the repo root.")
    api = Api(os.environ.get("BACKEND_URL", "http://localhost:5000"), key)
    log(f"JustInk agent polling {api.base} every {POLL_SECONDS}s")
    while True:
        try:
            poll(api)
        except Exception as e:  # noqa: BLE001 - keep running through network blips
            log(f"poll failed: {e}")
        if "--once" in sys.argv:
            break
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
