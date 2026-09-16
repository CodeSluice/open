# CLEAN — validated path, small functions.
import os


def save_report(filename, data):
    full = os.path.realpath(os.path.join(BASE_DIR, filename))
    if not full.startswith(os.path.realpath(BASE_DIR)):
        raise ValueError("path escapes base dir")
    return open(full, "w").write(data)


def add(a, b):
    return a + b
