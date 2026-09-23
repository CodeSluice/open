# `vibeguardgate` — Python SDK

Python client for the VibeGuardGate gateway: send files to a gateway (or the hosted
one) and get the 3-phase report back — `code_health_score`, `gate_decision`
(`ALLOW` / `BLOCK`) and the findings with prompt-ready fixes.

```bash
pip install -e packages/python-sdk        # from a clone (PyPI release pending)
```

```python
from vibeguardgate_sdk import VibeGuardGate

gate = VibeGuardGate(api_key="vg_…", server="https://your-gateway")
report = gate.scan({"backend/api.py": open("backend/api.py").read()})
print(report["gate_decision"], report["code_health_score"])
```

## Keeping it in sync

`vibeguardgate_sdk.py` here is a mirror of `packages/cli/python/vibeguardgate_sdk.py`,
which is the copy the npm CLI ships. The CI job `python-sdk` fails if the two ever
differ, so **edit the file in the private monorepo** and let the package sync carry it
— never edit just one side.
