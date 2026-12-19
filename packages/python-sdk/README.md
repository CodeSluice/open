# `codesluice` — Python SDK

Python client for the CodeSluice gateway: send files to a gateway and get the report back —
`gate_decision` (`ALLOW` / `BLOCK`), `health_score` and findings.

```bash
pip install -e packages/python-sdk        # from a clone (PyPI release pending)
```

```python
from codesluice_sdk import CodeSluiceSDK

gateway = CodeSluiceSDK(api_key="codesluice_…", endpoint="https://your-gateway")
report = gateway.scan(email="dev@example.com", files={"app.py": open("app.py").read()})
print(report["gate_decision"], report.get("health_score"))
```

## Keeping it in sync

`codesluice_sdk.py` here is a mirror of `packages/cli/python/codesluice_sdk.py`, which is the
copy the npm CLI ships. The CI job `python-sdk` fails if the two ever differ, so **edit the
file in the private monorepo** and let the package sync carry it — never edit just one side.
