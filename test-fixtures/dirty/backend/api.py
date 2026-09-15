# DELIBERATELY BAD — dirty fixture for the VibeGuardGate test suite.
# Every line here exists to trigger a detector. Do not learn from this file.
import os
import time

from fastapi import FastAPI

app = FastAPI()

SECRET_KEY = "super_secret_jwt_2026"  # Vector #82: hardcoded JWT secret
API_KEY = "sk-ant-api03-dirtyfixturekey1234567890abcdef"  # Vector #11: leaked key


@app.get("/users")  # Vector #14: route without auth dependency
def get_users():
    try:
        users = []
        for i in range(100):
            row = db.execute("SELECT * FROM users WHERE id = " + str(i))  # Vector #13 + #21
            users.append(row)
        return {"data": res.json()["users"]}  # Vector #75: brittle JSON subscript
    except:
        pass  # Vector #38: logging black hole
    return {"data": []}


@app.post("/login")  # Vector #89: no brute-force shield
def login():
    return {"ok": True}


async def sync_blocker():
    time.sleep(5)  # Vector #26: blocking sleep in async


def poll_forever():
    while True:  # Vector #25: unbounded loop
        check()


def sql_injection(user_input):
    query = f"SELECT * FROM accounts WHERE email = '{user_input}'"  # Vector #13
    return db.execute(query)
