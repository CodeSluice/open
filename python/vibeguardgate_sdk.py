#!/usr/bin/env python3
"""VibeGuardGate Python SDK — gateway client for Python-first stacks.

Standalone, stdlib-only (urllib). Use it in pre-commit hooks or CI to block
pushes when the gateway reports BLOCK:

    from vibeguardgate_sdk import VibeGuardGateSDK
    client = VibeGuardGateSDK(api_key="...", endpoint="https://your-gateway")
    result = client.scan(email="dev@example.com", files={"app.py": code})
    # result["gate_decision"] in ("ALLOW", "BLOCK")

CLI usage:
    python vibeguardgate_sdk.py --key K --server URL <file> [<file>...]
"""

from __future__ import annotations

import json
import sys
import urllib.request


class VibeGuardGateSDK:
    def __init__(self, api_key: str, endpoint: str):
        self.api_key = api_key
        self.endpoint = endpoint.rstrip("/")

    def scan(self, email: str, files: dict[str, str], channel: str = "cli") -> dict:
        url = f"{self.endpoint}/v1/gateway/scan"
        headers = {"X-VibeGuard-Key": self.api_key, "Content-Type": "application/json"}
        payload = {"channel": channel, "user_email": email, "files": files}
        req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:  # never crash the build silently — fail CLOSED
            return {
                "gate_decision": "BLOCK",
                "health_score": 0,
                "error": f"gateway unreachable: {exc}",
                "report": {"isolated_findings": []},
            }


def _main(argv: list[str]) -> int:
    import argparse

    parser = argparse.ArgumentParser(prog="vibeguardgate_sdk", description="VibeGuardGate gateway client")
    parser.add_argument("--key", required=True, help="X-VibeGuard-Key")
    parser.add_argument("--server", required=True, help="gateway base URL")
    parser.add_argument("--email", default=None, help="user email (for alerts)")
    parser.add_argument("files", nargs="+", help="files to scan")
    args = parser.parse_args(argv)

    files: dict[str, str] = {}
    for path in args.files:
        files[path] = open(path, encoding="utf-8", errors="replace").read()

    client = VibeGuardGateSDK(args.key, args.server)
    result = client.scan(email=args.email or "", files=files)
    print(json.dumps(result, indent=2))
    return 0 if result.get("gate_decision") == "ALLOW" else 1


if __name__ == "__main__":
    sys.exit(_main(sys.argv[1:]))
