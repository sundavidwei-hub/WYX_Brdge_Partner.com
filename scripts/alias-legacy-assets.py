#!/usr/bin/env python3
"""Publish compatibility aliases for asset URLs from an older /platform HTML.

An intermittent stale /platform HTML snapshot (an edge-cached page or a second
origin) still references asset hashes from an earlier build. Those requests reach
this origin and return 404, so the browser shows a blank page. Serving the current
chunk under the legacy name lets any older HTML snapshot bootstrap the current app.

The current counterparts are resolved from the fresh build on every deploy, so
aliases stay correct when hashes change. Additional legacy names can be supplied
with --from-html <captured-stale-page.html>.
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
from pathlib import Path

# Known stale snapshot from 2026-11-15 (www.wuyougucare.cn/platform).
KNOWN_LEGACY = [
    "index-BDBfVWxR.js",
    "index-BCleT8LV.css",
    "page-d5jCED6b.js",
    "page-Cu0oOnWy.css",
    "layout-segment-context-DigdXYVG.js",
]

ASSET_REF = re.compile(r"/assets/([A-Za-z0-9_.\-]+\.(?:js|mjs|css))(?:\?[^ \"')\\<]*)?")

# role -> glob for the current counterpart
ROLE_GLOBS = {
    "entry": "index-*.js",
    "global-css": "index-*.css",
    "page-js": "page-*.js",
    "page-css": "page-*.css",
    "layout": "layout-segment-context-*.js",
    "framework": "framework-*.js",
    "runtime": "rolldown-runtime-*.js",
    "pdf": "pdf-*.js",
    "worker": "pdf.worker.min-*.mjs",
}


def role_of(name: str) -> str | None:
    if re.match(r"^index-.*\.js$", name):
        return "entry"
    if re.match(r"^index-.*\.css$", name):
        return "global-css"
    if re.match(r"^page-.*\.js$", name):
        return "page-js"
    if re.match(r"^page-.*\.css$", name):
        return "page-css"
    if name.startswith("layout-segment-context-"):
        return "layout"
    if name.startswith("framework-"):
        return "framework"
    if name.startswith("rolldown-runtime-"):
        return "runtime"
    if re.match(r"^pdf-.*\.js$", name):
        return "pdf"
    if name.startswith("pdf.worker.min-"):
        return "worker"
    return None


def current_assets(dist: Path) -> dict[str, Path]:
    root = dist / "client" / "assets"
    found: dict[str, Path] = {}
    for role, pattern in ROLE_GLOBS.items():
        matches = sorted(p for p in root.glob(pattern) if p.is_file())
        if matches:
            found[role] = matches[0]
    return found


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dist", required=True, help="Path to the built dist/ directory")
    ap.add_argument(
        "--from-html",
        help="Optional captured stale HTML; its asset names are added to the alias set",
    )
    ap.add_argument("--check", action="store_true", help="Only verify the aliases")
    args = ap.parse_args()

    dist = Path(args.dist).resolve()
    root = dist / "client" / "assets"
    if not root.is_dir():
        print(f"ABORT: missing {root}", file=sys.stderr)
        return 2

    legacy = set(KNOWN_LEGACY)
    if args.from_html:
        text = Path(args.from_html).read_text(errors="replace")
        legacy.update(ASSET_REF.findall(text))

    current = current_assets(dist)
    missing_roles = [r for r in ROLE_GLOBS if r not in current]
    if missing_roles:
        print(f"  WARN: no current asset for roles {missing_roles}", file=sys.stderr)

    created: list[str] = []
    skipped: list[str] = []
    for name in sorted(legacy):
        target = root / name
        if target.is_file():
            skipped.append(name)
            continue
        role = role_of(name)
        source = current.get(role) if role else None
        if not source:
            print(f"  WARN: no role mapping for {name}", file=sys.stderr)
            continue
        shutil.copyfile(source, target)
        created.append(f"{name} -> {source.name}")

    if args.check:
        absent = [n for n in sorted(legacy) if not (root / n).is_file()]
        print(f"  alias check: {len(legacy) - len(absent)}/{len(legacy)} present")
        for n in absent:
            print(f"  FAIL missing alias {n}", file=sys.stderr)
        return 1 if absent else 0

    for line in created:
        print(f"  alias {line}")
    print(
        f"  created {len(created)} legacy aliases, {len(skipped)} already present, "
        f"{len(legacy)} total"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
