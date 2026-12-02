#!/usr/bin/env python3
"""Fill Composer's dist cache from shallow git fetches.

In the cloud container api.github.com zipballs are refused, and Composer's own fallback is a full clone of every
package (gigabytes). This fetches each locked package at its exact source reference (depth 1) and archives it as the
zip Composer looks for, so a normal `composer install` then takes seconds:

    python3 scripts/prefill-composer-cache.py composer.lock "$(composer config --global cache-files-dir)" /tmp/composer-git
    php8.5 "$(which composer)" install

Usage: prefill-composer-cache.py <composer.lock> <cache files dir> <work dir>
The zip goes to <cache>/<package name>/<sha1 of the dist url>.zip (Composer 2's cache key).
"""
import hashlib
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

lock_path, cache_dir, work_dir = sys.argv[1], sys.argv[2], sys.argv[3]
lock = json.load(open(lock_path))
packages = lock.get("packages", []) + lock.get("packages-dev", [])


def run(args, cwd=None):
    return subprocess.run(args, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def one(p):
    name = p["name"]
    dist = p.get("dist") or {}
    src = p.get("source") or {}
    if not dist.get("url"):
        return name, "no-dist"
    key = hashlib.sha1(dist["url"].encode()).hexdigest()
    out = os.path.join(cache_dir, name, key + "." + dist.get("type", "zip"))
    if os.path.exists(out) and os.path.getsize(out) > 0:
        return name, "cached"
    ref = src.get("reference") or dist.get("reference")
    url = src.get("url")
    if not url:
        # packages without a source (phpstan/phpstan): derive the repository from the dist url
        parts = dist["url"].split("/repos/")[-1].split("/")
        url = "https://github.com/%s/%s.git" % (parts[0], parts[1])
    repo = os.path.join(work_dir, name.replace("/", "__"))
    os.makedirs(repo, exist_ok=True)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    r = run(["git", "init", "-q", "--bare", repo])
    for attempt in range(3):
        r = run(["git", "fetch", "-q", "--depth", "1", url, ref], cwd=repo)
        if r.returncode == 0:
            break
    if r.returncode != 0:
        return name, "FETCH-FAILED " + r.stdout.strip()[-200:]
    r = run(["git", "archive", "--format=zip", "--prefix=pkg/", "-o", out, "FETCH_HEAD"], cwd=repo)
    if r.returncode != 0:
        return name, "ARCHIVE-FAILED " + r.stdout.strip()[-200:]
    subprocess.run(["rm", "-rf", repo])
    return name, "ok"


with ThreadPoolExecutor(max_workers=6) as ex:
    results = list(ex.map(one, packages))

bad = [(n, s) for n, s in results if s not in ("ok", "cached")]
print("packages:", len(results), "ok:", sum(1 for _, s in results if s == "ok"),
      "cached:", sum(1 for _, s in results if s == "cached"), "bad:", len(bad))
for n, s in bad:
    print("  ", n, s)
