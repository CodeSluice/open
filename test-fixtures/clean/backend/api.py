# Clean fixture: a well-behaved FastAPI app that must produce ZERO findings.
import asyncio
import os

from fastapi import Depends, FastAPI
from slowapi import Limiter
from slowapi.util import get_remote_address

app = FastAPI()
limiter = Limiter(key_func=get_remote_address)

SECRET_KEY = os.getenv("JWT_SECRET_KEY")  # from env, never a literal
DATABASE_URL = os.getenv("DATABASE_URL")


def get_current_user():
    return {"id": 1}


@app.get("/health")
def health(current_user: dict = Depends(get_current_user)):
    return {"status": "ok"}


@app.post("/login")
@limiter.limit("5/minute")  # brute-force shield (Vector #89)
def login():
    return {"ok": True}


@app.get("/users")
@limiter.limit("100/minute")  # rate limited (Vector #71)
def get_users(current_user: dict = Depends(get_current_user)):
    try:
        rows = db.execute("SELECT id, email FROM users WHERE id = %s", (current_user["id"],))
        return {"data": [dict(r) for r in rows]}
    except Exception as exc:  # logged, not swallowed (Vector #38)
        logger.error("user fetch failed", exc_info=exc)
        raise


async def fetch_remote():
    await asyncio.sleep(0.1)  # async sleep, non-blocking (Vector #26)
    resp = await http.get("https://api.example.com/v1/data")
    payload = resp.json()
    return payload.get("items", [])  # defensive access (Vector #75)
