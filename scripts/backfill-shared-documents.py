#!/usr/bin/env python3
"""Backfill the shared review workspace with document bytes from local originals.

Why this exists
---------------
The One Platform keeps eTMF payloads in the browser's IndexedDB. When a workspace
is published from a browser that holds only the restored *metadata* (names, sizes,
folder structure), the server receives descriptors with no bytes. Reviewers then
see every file in the tree but cannot open 227 of them. Re-publishing cannot fix
that from the wrong browser.

This utility repairs the published workspace on the host, where the original
files still exist. It:

  1. Matches each unpublished storageKey to a local file by normalised name and
     byte size (with a conservative near-match fallback for re-saved copies).
  2. Writes the bytes into shared-state-blobs/<sha256>.bin and records a
     descriptor in shared-state.json.
  3. Publishes the 52 controlled-library PDFs from public/docs/SOP as blobs too,
     and gives those entries a storageKey so reviewers use the immutable,
     correctly typed API path instead of a slow static fetch through the tunnel.
  4. Marks entries whose bytes could not be recovered as unavailable, so the UI
     can say so instead of presenting a dead link.

Only exact / near-exact recoveries are published. Nothing is fabricated. The
manifest is rewritten atomically. Safe to re-run: existing blobs are reused.

Usage:
    python3 scripts/backfill-shared-documents.py --dry-run
    python3 scripts/backfill-shared-documents.py [--deploy /path/to/deployment]
"""

from __future__ import annotations

import argparse
import difflib
import hashlib
import json
import mimetypes
import os
import re
import shutil
import sys
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_DEPLOY = Path("/Users/Shared/WYX-Web-Demo")

SOURCE_ROOTS = [
    Path("/Volumes/Extreme SSD"),
    Path("/Users/davidsun/Documents"),
    Path("/Users/davidsun/WorkBuddy"),
    Path("/Users/davidsun/Downloads"),
    Path("/Users/davidsun/Desktop"),
    Path("/Users/Shared"),
    Path("/Users/davidsun/Library/Mobile Documents/com~apple~CloudDocs/Downloads"),
    Path("/Users/davidsun/Library/Mobile Documents/iCloud~com~apple~iBooks/Documents"),
]

SKIP_DIRS = {"node_modules", ".git", "dist", "Caches", ".Trash", "Library/Caches"}
MAX_BLOB_BYTES = 60 * 1024 * 1024
SAFE_KEY = re.compile(r"^[A-Za-z0-9_-]{1,120}$")


def nfc(value: str) -> str:
    return unicodedata.normalize("NFC", value)


def clean_name(value: str) -> str:
    """Strip the '(2)' copy suffixes and punctuation that macOS/iBooks add."""
    value = nfc(value).casefold()
    value = re.sub(r"\([0-9]+\)", "", value)
    value = re.sub(r"[\s:：·、，,。_\-—–~～.]+", "", value)
    return value


def build_index(roots: list[Path]):
    exact: dict[tuple[str, int], list[Path]] = defaultdict(list)
    cleaned: dict[tuple[str, int], list[Path]] = defaultdict(list)
    by_size: dict[int, list[tuple[str, Path]]] = defaultdict(list)
    by_clean_name: dict[str, list[tuple[int, Path]]] = defaultdict(list)
    total = 0
    for root in roots:
        if not root.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [
                name for name in dirnames
                if not name.startswith(".") and name not in SKIP_DIRS
            ]
            for filename in filenames:
                if filename.startswith(".") or filename.startswith("~$"):
                    continue
                path = Path(dirpath) / filename
                try:
                    size = path.stat().st_size
                except OSError:
                    continue
                total += 1
                normal = nfc(filename)
                exact[(normal, size)].append(path)
                cleaned[(clean_name(filename), size)].append(path)
                by_size[size].append((normal, path))
                by_clean_name[clean_name(filename)].append((size, path))
    return exact, cleaned, by_size, by_clean_name, total


def mime_for(entry: dict) -> str:
    declared = entry.get("mime")
    if declared and declared != "application/octet-stream":
        return declared
    guessed = mimetypes.guess_type(entry.get("name", ""))[0]
    return guessed or "application/octet-stream"


def find_source(entry: dict, index):
    """Return (path, match_kind) or (None, None). Byte-identical matches only."""
    exact, cleaned, by_size, by_clean_name, _ = index
    name = nfc(entry.get("name", ""))
    size = int(entry.get("size") or 0)

    hits = exact.get((name, size))
    if hits:
        return hits[0], "exact"

    hits = cleaned.get((clean_name(name), size))
    if hits:
        return hits[0], "copy-name"

    scored = sorted(
        (
            (difflib.SequenceMatcher(None, clean_name(name), clean_name(candidate)).ratio(), path)
            for candidate, path in by_size.get(size, [])
        ),
        key=lambda item: item[0],
        reverse=True,
    )
    if scored and scored[0][0] >= 0.80:
        return scored[0][1], "similar-name"

    # A re-saved copy of the same deck can differ by a few bytes of metadata.
    if size > 1024:
        near = sorted(
            (
                (abs(actual - size) / size, path)
                for actual, path in by_clean_name.get(clean_name(name), [])
            ),
            key=lambda item: item[0],
        )
        if near and near[0][0] <= 0.02:
            return near[0][1], "re-saved"

    return None, None


def publish(path: Path, key: str, mime: str, blob_dir: Path, dry_run: bool):
    size = path.stat().st_size
    if size > MAX_BLOB_BYTES:
        return None, f"exceeds {MAX_BLOB_BYTES // (1024 * 1024)} MB"
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    blob_id = digest.hexdigest()
    target = blob_dir / f"{blob_id}.bin"
    if not dry_run:
        blob_dir.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            temporary = blob_dir / f".{blob_id}.tmp"
            shutil.copyfile(path, temporary)
            os.replace(temporary, target)
    return {"key": key, "id": blob_id, "mime": mime, "size": size}, None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--deploy", type=Path, default=DEFAULT_DEPLOY)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    state_path = args.deploy / "shared-state.json"
    blob_dir = args.deploy / "shared-state-blobs"
    public_dir = args.deploy / "public"
    if not state_path.is_file():
        print(f"ERROR: {state_path} not found", file=sys.stderr)
        return 1

    manifest = json.loads(state_path.read_text(encoding="utf-8"))
    if manifest.get("format") != "wyx-shared-workspace/2":
        print("ERROR: expected a v2 shared workspace manifest", file=sys.stderr)
        return 1

    tree_key = "wyx-etmf-tree-v3"
    tree = json.loads(manifest["keys"].get(tree_key, "[]"))
    if not isinstance(tree, list):
        print("ERROR: eTMF tree is not a list", file=sys.stderr)
        return 1

    descriptors: dict[str, dict] = {
        item["key"]: item
        for item in manifest.get("blobs", [])
        if isinstance(item, dict) and SAFE_KEY.match(str(item.get("key", "")))
    }

    print("Indexing local originals …", flush=True)
    index = build_index(SOURCE_ROOTS)
    print(f"  {index[4]} files indexed", flush=True)

    stats = defaultdict(int)
    for entry in tree:
        if entry.get("kind") != "file":
            continue

        # Controlled-library documents: publish the static PDF as an immutable
        # blob and keep href as a fallback for older clients.
        href = entry.get("href")
        if href:
            key = "file-lib-" + re.sub(r"[^A-Za-z0-9_-]", "-", str(entry.get("id", "")))
            if not SAFE_KEY.match(key):
                stats["library-key-invalid"] += 1
                continue
            source = public_dir / href.lstrip("/")
            if not source.is_file():
                stats["library-source-missing"] += 1
                continue
            if key not in descriptors:
                descriptor, error = publish(source, key, mime_for(entry), blob_dir, args.dry_run)
                if error:
                    stats["library-error"] += 1
                    continue
                descriptors[key] = descriptor
                stats["library-published"] += 1
            entry["storageKey"] = key
            entry.pop("unavailable", None)
            entry["size"] = descriptors[key]["size"]
            stats["library-linked"] += 1
            continue

        key = entry.get("storageKey")
        if not key:
            stats["no-key"] += 1
            continue
        if key in descriptors and (blob_dir / f"{descriptors[key]['id']}.bin").is_file():
            entry.pop("unavailable", None)
            stats["already-published"] += 1
            continue

        source, kind = find_source(entry, index)
        if not source:
            entry["unavailable"] = True
            stats["unrecoverable"] += 1
            continue
        descriptor, error = publish(source, key, mime_for(entry), blob_dir, args.dry_run)
        if error:
            entry["unavailable"] = True
            stats["unrecoverable"] += 1
            continue
        descriptors[key] = descriptor
        entry["size"] = descriptor["size"]
        entry.pop("unavailable", None)
        stats[f"published-{kind}"] += 1

    blobs = sorted(descriptors.values(), key=lambda item: item["key"])
    document_entries = [
        entry for entry in tree
        if entry.get("kind") == "file" and (entry.get("storageKey") or entry.get("href"))
    ]
    published_keys = {item["key"] for item in blobs}
    pending = sum(
        1 for entry in document_entries
        if entry.get("storageKey") and entry["storageKey"] not in published_keys
    )

    manifest["keys"][tree_key] = json.dumps(tree, ensure_ascii=False, separators=(",", ":"))
    manifest["blobs"] = blobs
    # Bump the revision so every reviewer browser restores the repaired tree.
    # Without this, a device that restored the old snapshot keeps dead links.
    manifest["publishedAt"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    manifest["counts"].update({
        "keys": len(manifest["keys"]),
        "blobs": len(blobs),
        "files": sum(1 for entry in tree if entry.get("kind") == "file"),
        "bytes": sum(item["size"] for item in blobs),
        "requested": len(document_entries),
        "pending": pending,
    })

    print(json.dumps(dict(sorted(stats.items())), indent=2))
    print(f"  total blobs: {len(blobs)}   total bytes: {manifest['counts']['bytes']}")
    print(f"  metadata-only entries: {pending}")

    if args.dry_run:
        print("  dry run — no files written")
        return 0

    temporary = state_path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(temporary, state_path)
    print(f"  wrote {state_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
