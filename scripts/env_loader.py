#!/usr/bin/env python3
"""Small helper that reads .env files for the backup scripts.

It fills only values that are not already in the real environment, so a project
secret always wins over a local .env file. It handles values that run over
several lines inside quotes, which a plain line reader cannot do.
"""

from __future__ import annotations

import os


def find_roots() -> list[str]:
    """Return this folder and its parents, nearest first."""
    roots = [os.path.dirname(os.path.abspath(__file__))]
    for _ in range(4):
        roots.append(os.path.dirname(roots[-1]))
    return roots


def parse_env(text: str) -> dict[str, str]:
    """Read NAME=value pairs, including quoted values that span several lines."""
    values: dict[str, str] = {}
    lines = text.splitlines()
    index = 0
    while index < len(lines):
        line = lines[index].strip()
        index += 1
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name = name.strip()
        value = value.strip()
        if value[:1] in ("'", '"'):
            quote = value[0]
            body = value[1:]
            while not body.endswith(quote) and index < len(lines):
                body += "\n" + lines[index]
                index += 1
            if body.endswith(quote):
                body = body[:-1]
            values[name] = body
        else:
            values[name] = value
    return values


def load_env_files() -> list[str]:
    """Fill missing values from local .env files. Returns the files used."""
    used: list[str] = []
    for root in find_roots():
        for relative in ("mangucodes/.env", "project/.env", ".env"):
            path = os.path.join(root, relative)
            if not os.path.isfile(path) or path in used:
                continue
            with open(path, encoding="utf-8", errors="replace") as handle:
                values = parse_env(handle.read())
            for name, value in values.items():
                os.environ.setdefault(name, value)
            used.append(path)
    return used


def env(name: str) -> str:
    """Return a value with no surrounding spaces or quotes."""
    return os.environ.get(name, "").strip().strip("'").strip('"')
