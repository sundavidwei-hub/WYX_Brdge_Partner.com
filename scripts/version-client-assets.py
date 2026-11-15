#!/usr/bin/env python3
"""Give every client asset URL a deploy-scoped cache key.

Why this exists
---------------
Vite emits content-hashed, immutable assets (``/assets/index-<hash>.js``). During a
deploy, a request can reach an edge PoP after the old server is replaced but before the
new asset files are fully copied. Cloudflare then caches the resulting 404 under an
``immutable`` URL. A hard refresh does not clear it, and the platform never hydrates.

Appending ``?v=<deploy token>`` to every asset URL gives each release a fresh cache key,
so a stale negative entry from an earlier deploy can never be reused. The query string
is ignored by the static file server and is part of the CDN cache key.

Files patched
-------------
* every ``dist/server/**/__vite_rsc_assets_manifest.js`` (vinext keeps one copy for the
  server entry and one for the SSR bundle; both emit asset URLs into the HTML)
* every ``dist/client/assets/*.js|mjs|css`` (Vite's ``__vite__mapDeps`` tables and
  dynamic-import URLs are plain strings inside the built chunks)
"""
from __future__ import annotations

import argparse
import hashlib
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

# Matches "/assets/foo.js" and "assets/foo.js", with or without an earlier ?v= token.
# The negative lookahead avoids matching "assets/foo.js" inside "assets/foo.js.map".
ASSET_PATH = re.compile(
    r"(?P<path>(?:/)?assets/[A-Za-z0-9_.\-]+\.(?:js|mjs|css))"
    r"(?![\w.\-])(?:\?v=[A-Za-z0-9_.\-]+)?"
)
TEXT_SUFFIXES = {".js", ".mjs", ".css"}


def asset_fingerprint(dist: Path) -> str:
    """Stable fingerprint of the built client asset set."""
    root = dist / "client" / "assets"
    if not root.is_dir():
        raise SystemExit(f"ABORT: missing {root}")
    rows = sorted(
        f"{p.name}:{p.stat().st_size}" for p in root.iterdir() if p.is_file()
    )
    return hashlib.sha256("\n".join(rows).encode()).hexdigest()[:12]


def make_token(dist: Path) -> str:
    """Fresh per deploy, with a content fingerprint for traceability.

    Asset responses carry ``CDN-Cache-Control: no-store``, so a new cache key costs
    nothing at the edge and guarantees that no previously poisoned URL is reused.
    """
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    return f"{stamp}-{asset_fingerprint(dist)}"


def target_files(dist: Path) -> list[Path]:
    files = sorted((dist / "server").rglob("__vite_rsc_assets_manifest.js"))
    assets = dist / "client" / "assets"
    if assets.is_dir():
        files += sorted(
            p for p in assets.iterdir() if p.is_file() and p.suffix in TEXT_SUFFIXES
        )
    return files


def rewrite(text: str, token: str) -> tuple[str, int]:
    return ASSET_PATH.subn(lambda m: f"{m.group('path')}?v={token}", text)


def check(dist: Path) -> int:
    """Verify every asset URL is versioned and every referenced file exists."""
    files = target_files(dist)
    if not files:
        print("  FAIL: no manifest files found", file=sys.stderr)
        return 1
    bad: list[str] = []
    versions: set[str] = set()
    total = 0
    for path in files:
        text = path.read_text(errors="replace")
        total += len(ASSET_PATH.findall(text))
        for match in ASSET_PATH.finditer(text):
            url = match.group(0)
            versions.add(url.split("?v=", 1)[-1] if "?v=" in url else "")
            clean = match.group("path").lstrip("/")
            if not (dist / "client" / clean).is_file():
                bad.append(f"missing file: {clean} ({path.name})")
        # Anything that looks like an asset path but lacks the version token.
        for match in re.finditer(
            r"(?:/)?assets/[A-Za-z0-9_.\-]+\.(?:js|mjs|css)(?![\w.\-])", text
        ):
            tail = text[match.end() : match.end() + 4]
            if not tail.startswith("?v="):
                bad.append(f"unversioned: {match.group(0)} ({path.name})")
    for line in sorted(set(bad)):
        print(f"  FAIL {line}", file=sys.stderr)
    print(
        f"  checked {len(files)} built files, {total} asset URLs, "
        f"{len(set(bad))} problems, tokens={sorted(v for v in versions if v)}"
    )
    return 1 if bad else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dist", required=True, help="Path to the built dist/ directory")
    ap.add_argument("--token", help="Explicit deploy token (default: generated)")
    ap.add_argument("--print-token", action="store_true", help="Print the token only")
    ap.add_argument("--check", action="store_true", help="Verify an already patched dist")
    args = ap.parse_args()

    dist = Path(args.dist).resolve()
    if not (dist / "server" / "__vite_rsc_assets_manifest.js").is_file():
        print("ABORT: missing dist/server/__vite_rsc_assets_manifest.js", file=sys.stderr)
        return 2

    token = args.token or make_token(dist)
    if args.print_token:
        print(token)
        return 0
    if args.check:
        return check(dist)

    files = target_files(dist)
    patched = 0
    total = 0
    for path in files:
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        new_text, count = rewrite(text, token)
        if not count:
            continue
        if path.name == "__vite_rsc_assets_manifest.js":
            marker = f"// deploy asset cache key: {token}\n"
            new_text = re.sub(
                r"^// deploy asset cache key:.*\n", marker, new_text, count=1
            )
            if not new_text.startswith("// deploy asset cache key:"):
                new_text = marker + new_text
        path.write_text(new_text)
        patched += 1
        total += count
    if not total:
        print("ABORT: no asset URLs found in built files", file=sys.stderr)
        return 2
    print(f"  versioned {total} asset URLs in {patched} files with ?v={token}")
    return check(dist)


if __name__ == "__main__":
    raise SystemExit(main())
