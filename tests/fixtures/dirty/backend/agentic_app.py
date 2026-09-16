# DELIBERATELY BAD — agentic fixture (ASI07/ASI08).
import time
import requests


def relay_to_planner(decision):
    # V115 (ASI07): inter-agent call with NO auth header
    return requests.post("http://planner-agent:8080/agents/decide", json={"decision": decision})


def retry_job():
    # V116 (ASI08): uncapped while-True retry with sleep, no attempt counter
    while True:
        try:
            return requests.get("http://worker-agent:8080/jobs/next", timeout=10)
        except Exception:
            time.sleep(5)  # retry forever — cascading failure
