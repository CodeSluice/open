# CLEAN — well-guarded LLM integration. Must produce ZERO findings.
import torch
import yaml
from transformers import AutoModel

STATIC_SYSTEM_PROMPT = "You are a helpful assistant that answers questions."  # no V107: no creds/auth rules


def answer(question: str):
    # V101-safe: system prompt is static; user input stays in its own message
    return client.messages.create(
        model="claude-3-5-sonnet",
        max_tokens=1024,  # V110-safe
        timeout=30.0,  # V110-safe
        messages=[
            {"role": "system", "content": STATIC_SYSTEM_PROMPT},
            {"role": "user", "content": question},
        ],
    )


def run_reply(model_reply):
    # V105-safe: no eval — use a safe parser
    import json

    try:
        return json.loads(model_reply)
    except ValueError:
        return None


def load_model():
    # V103-safe: pinned revision + weights_only
    model = AutoModel.from_pretrained("some-user/some-repo", revision="a1b2c3d4e5f6")
    weights = torch.load("weights.pt", weights_only=True)
    return model, weights


def parse(reply):
    return yaml.safe_load(reply)  # V105-safe
