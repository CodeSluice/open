# CLEAN — properly guarded agent integration. Must produce ZERO findings.
import time
import requests


def relay_to_planner(decision, api_key):
    # V115-safe: authenticated inter-agent call
    return requests.post(
        "http://planner-agent:8080/agents/decide",
        json={"decision": decision},
        headers={"Authorization": f"Bearer {api_key}"},
    )


def retry_job(api_key):
    # V116-safe: capped retry with backoff
    attempts = 0
    max_attempts = 3
    while attempts < max_attempts:
        try:
            return requests.get("http://worker-agent:8080/jobs/next", timeout=10, headers={"Authorization": f"Bearer {api_key}"})
        except Exception:
            attempts += 1
            time.sleep(2**attempts)  # exponential backoff
    raise RuntimeError("job fetch failed after retries")
