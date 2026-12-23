#!/usr/bin/env python3
"""Refresh Linux artifact entries in Rune's chat-rune.bundle.json after xz repack."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys

APP_ID = "dev.fastchat.rune"


def norm_arch(arch: str) -> str:
    return {"amd64": "x86_64", "arm64": "aarch64"}.get(arch, arch)


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def tree_bytes(root: str) -> int:
    total = 0
    for base, _dirs, files in os.walk(root):
        for name in files:
            path = os.path.join(base, name)
            if os.path.isfile(path) and not os.path.islink(path):
                total += os.path.getsize(path)
    return total


def entry(path: str, fmt: str, arch: str, target_key: str | None = None) -> dict:
    return {
        "blake3": None,
        "bytes": os.path.getsize(path),
        "format": fmt,
        "path": os.path.abspath(path),
        "sha256": sha256_file(path),
        "target_key": target_key or f"linux-{arch}-{fmt}",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", default="target/bundle")
    parser.add_argument("--arch", default=os.uname().machine)
    parser.add_argument("--version", required=True)
    args = parser.parse_args()

    arch = norm_arch(args.arch)
    deb_arch = {"x86_64": "amd64", "aarch64": "arm64"}.get(arch, arch)
    out_dir = os.path.abspath(args.out_dir)
    manifest_path = os.path.join(out_dir, "chat-rune.bundle.json")
    if not os.path.isfile(manifest_path):
        print(f"update-bundle-json: no manifest at {manifest_path}; skipping", file=sys.stderr)
        return 0

    with open(manifest_path, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    staging = os.path.join(out_dir, f"chat-rune-linux-{arch}")
    tarxz = os.path.join(out_dir, f"chat-rune-linux-{arch}.tar.xz")
    deb = os.path.join(out_dir, f"chat-rune_{args.version}_{deb_arch}.deb")
    legacy_targz = os.path.join(out_dir, f"chat-rune-linux-{arch}.tar.gz")

    updated: list[dict] = []
    seen_formats: set[str] = set()
    for artifact in data.get("artifacts", []):
        fmt = artifact.get("format")
        if fmt == "linux-dir":
            if os.path.isdir(staging):
                artifact = dict(artifact)
                artifact.update(
                    bytes=tree_bytes(staging),
                    path=os.path.abspath(staging),
                    target_key=artifact.get("target_key", f"linux-{arch}-dir"),
                )
                updated.append(artifact)
            continue
        if fmt == "deb":
            if os.path.isfile(deb):
                updated.append(entry(deb, "deb", arch, artifact.get("target_key", f"linux-{arch}-deb")))
                seen_formats.add("deb")
            continue
        if fmt == "tar-gz":
            if os.path.isfile(legacy_targz):
                updated.append(entry(legacy_targz, "tar-gz", arch, artifact.get("target_key", f"linux-{arch}-tar-gz")))
            continue
        if fmt == "tar-xz":
            continue  # appended below if present
        updated.append(artifact)

    if os.path.isfile(tarxz):
        updated.append(entry(tarxz, "tar-xz", arch, f"linux-{arch}-tar-xz"))
    if os.path.isfile(deb) and "deb" not in seen_formats:
        updated.append(entry(deb, "deb", arch, f"linux-{arch}-deb"))

    data["app_id"] = data.get("app_id", APP_ID)
    data["artifacts"] = updated
    tmp_path = manifest_path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, sort_keys=True)
        handle.write("\n")
    os.replace(tmp_path, manifest_path)
    print(f"Updated {manifest_path}: " + ", ".join(f"{a['format']}={a['bytes']}" for a in updated))
    return 0


if __name__ == "__main__":
    sys.exit(main())
