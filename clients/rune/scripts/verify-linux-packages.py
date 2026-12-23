#!/usr/bin/env python3
"""Validate Linux xz packages (tar.xz and/or deb) with Python stdlib only.

Checks decimal size budget, ar member names, xz integrity, root ownership and
modes, expected files/AppStream metainfo, and that archive payloads match the
staged directory tree byte-for-byte.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import stat
import sys
import tarfile
import xml.etree.ElementTree as ET

APP_ID = "dev.fastchat.rune"
DEB_ARCH = {"x86_64": "amd64", "aarch64": "arm64"}


class VerifyError(Exception):
    pass


def require(condition: bool, message: str) -> None:
    if not condition:
        raise VerifyError(message)


def norm_name(name: str) -> str:
    while name.startswith("./"):
        name = name[2:]
    if name == ".":
        return ""
    return name.rstrip("/")


def norm_arch(arch: str) -> str:
    return {"amd64": "x86_64", "arm64": "aarch64"}.get(arch, arch)


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_safe_path(name: str) -> None:
    require(not name.startswith("/"), f"absolute archive path: {name}")
    parts = name.split("/")
    require(".." not in parts and "." not in parts, f"unsafe archive path: {name}")


def check_root_owner(member: tarfile.TarInfo, label: str, name: str) -> None:
    require(
        member.uid == 0 and member.gid == 0,
        f"{label}: {name} is not root:root (uid={member.uid} gid={member.gid})",
    )


def staging_manifest(staging: str) -> tuple[set[str], set[str]]:
    dirs: set[str] = set()
    files: set[str] = set()
    for root, subdirs, filenames in os.walk(staging):
        rel_root = os.path.relpath(root, staging)
        if rel_root == ".":
            rel_root = ""
        for d in subdirs:
            rel = norm_name(os.path.join(rel_root, d))
            check_safe_path(rel)
            dirs.add(rel)
        for f in filenames:
            rel = norm_name(os.path.join(rel_root, f))
            check_safe_path(rel)
            files.add(rel)
    return dirs, files


def check_metainfo(data: bytes, label: str) -> None:
    try:
        root = ET.fromstring(data)
    except ET.ParseError as exc:
        raise VerifyError(f"{label}: invalid metainfo XML: {exc}") from exc
    require(root.tag == "component", f"{label}: metainfo root is {root.tag}, expected component")
    require(root.attrib.get("type") == "desktop-application", f"{label}: metainfo type is not desktop-application")
    id_el = root.find("id")
    require(id_el is not None and (id_el.text or "").strip() == APP_ID, f"{label}: metainfo id is not {APP_ID}")
    launchable = root.find("launchable")
    require(
        launchable is not None
        and (launchable.text or "").strip() == f"{APP_ID}.desktop"
        and launchable.attrib.get("type") == "desktop-id",
        f"{label}: metainfo launchable desktop-id is not {APP_ID}.desktop",
    )


def check_staged_metadata(staging: str) -> None:
    desktop_path = os.path.join(staging, "usr/share/applications/dev.fastchat.rune.desktop")
    require(os.path.isfile(desktop_path), f"staging: missing {desktop_path}")
    with open(desktop_path, "r", encoding="utf-8") as handle:
        desktop_text = handle.read()
    for needle in ("[Desktop Entry]", "Type=Application", "Exec=chat-rune", "Icon=dev.fastchat.rune"):
        require(needle in desktop_text, f"staging: .desktop lacks {needle!r}")
    metainfo_path = os.path.join(staging, "usr/share/metainfo/dev.fastchat.rune.metainfo.xml")
    require(os.path.isfile(metainfo_path), f"staging: missing {metainfo_path}")
    with open(metainfo_path, "rb") as handle:
        check_metainfo(handle.read(), "staging")


def read_xz_tar(path: str, label: str, *, prefix: str = ""):
    """Return (dir_infos, file_infos, contents, dirs, files), normalized."""
    dir_infos: dict[str, tarfile.TarInfo] = {}
    file_infos: dict[str, tarfile.TarInfo] = {}
    contents: dict[str, bytes] = {}
    dirs: set[str] = set()
    files: set[str] = set()
    try:
        with tarfile.open(path, "r:xz") as tf:
            for member in tf:
                name = norm_name(member.name)
                check_safe_path(name)
                if prefix:
                    require(name == prefix or name.startswith(prefix + "/"), f"{label}: unexpected path {member.name}")
                    if name == prefix:
                        require(member.isdir(), f"{label}: top-level {prefix} is not a directory")
                        name = ""
                    else:
                        name = name[len(prefix) + 1 :]
                if name == "":
                    require(member.isdir(), f"{label}: archive root is not a directory")
                    check_root_owner(member, label, "root dir")
                    require(stat.S_IMODE(member.mode) == 0o755, f"{label}: root dir mode not 755")
                    continue
                require(member.isdir() or member.isreg(), f"{label}: unsupported member type for {member.name}")
                check_root_owner(member, label, name)
                if member.isdir():
                    dirs.add(name)
                    dir_infos[name] = member
                else:
                    files.add(name)
                    file_infos[name] = member
                    handle = tf.extractfile(member)
                    require(handle is not None, f"{label}: cannot read {member.name}")
                    data = handle.read()
                    require(len(data) == member.size, f"{label}: truncated member {member.name}")
                    contents[name] = data
    except VerifyError:
        raise
    except Exception as exc:
        raise VerifyError(f"{label}: xz/tar read failed: {exc}") from exc
    return dir_infos, file_infos, contents, dirs, files


def check_payload_matches_staging(
    staging: str,
    dir_infos: dict[str, tarfile.TarInfo],
    file_infos: dict[str, tarfile.TarInfo],
    contents: dict[str, bytes],
    dirs: set[str],
    files: set[str],
    label: str,
) -> None:
    expected_dirs, expected_files = staging_manifest(staging)
    require(
        files == expected_files,
        f"{label}: file set mismatch; missing={sorted(expected_files - files)}, extra={sorted(files - expected_files)}",
    )
    require(
        dirs == expected_dirs,
        f"{label}: dir set mismatch; missing={sorted(expected_dirs - dirs)}, extra={sorted(dirs - expected_dirs)}",
    )
    for rel in sorted(dirs):
        mode = stat.S_IMODE(dir_infos[rel].mode)
        require(mode == 0o755, f"{label}: dir {rel} mode {mode:o}, expected 755")
    for rel in sorted(expected_files):
        path = os.path.join(staging, rel)
        with open(path, "rb") as handle:
            expected_bytes = handle.read()
        require(
            hashlib.sha256(contents[rel]).digest() == hashlib.sha256(expected_bytes).digest(),
            f"{label}: payload mismatch for {rel}",
        )
        expected_mode = stat.S_IMODE(os.stat(path).st_mode)
        actual_mode = stat.S_IMODE(file_infos[rel].mode)
        require(actual_mode == expected_mode, f"{label}: {rel} mode {actual_mode:o}, expected {expected_mode:o}")


def check_launchable(staging: str, contents: dict[str, bytes], file_infos: dict[str, tarfile.TarInfo], label: str) -> None:
    require("usr/bin/chat-rune" in file_infos, f"{label}: missing usr/bin/chat-rune")
    require(stat.S_IMODE(file_infos["usr/bin/chat-rune"].mode) == 0o755, f"{label}: binary mode not 755")
    for rel in (
        "usr/share/applications/dev.fastchat.rune.desktop",
        "usr/share/icons/hicolor/256x256/apps/dev.fastchat.rune.png",
        "usr/share/chat-rune/licenses/LICENSE",
        "usr/share/chat-rune/licenses/NOTICE",
        "usr/share/metainfo/dev.fastchat.rune.metainfo.xml",
    ):
        require(rel in contents, f"{label}: missing {rel}")
    check_metainfo(contents["usr/share/metainfo/dev.fastchat.rune.metainfo.xml"], label)
    with open(os.path.join(staging, "usr/share/applications/dev.fastchat.rune.desktop"), "rb") as handle:
        require(contents["usr/share/applications/dev.fastchat.rune.desktop"] == handle.read(), f"{label}: desktop entry differs from staging")


def check_tar_xz(path: str, staging: str, arch: str, max_bytes: int) -> tuple[int, str]:
    label = os.path.basename(path)
    require(os.path.isfile(path), f"{label}: missing")
    size = os.path.getsize(path)
    require(size <= max_bytes, f"{label}: {size} bytes exceeds limit {max_bytes}")
    prefix = f"chat-rune-linux-{arch}"
    dir_infos, file_infos, contents, dirs, files = read_xz_tar(path, label, prefix=prefix)
    check_payload_matches_staging(staging, dir_infos, file_infos, contents, dirs, files, label)
    check_launchable(staging, contents, file_infos, label)
    return size, sha256_file(path)


def parse_ar(data: bytes, label: str) -> list[tuple[str, bytes]]:
    require(data.startswith(b"!<arch>\n"), f"{label}: not an ar archive")
    offset = 8
    members: list[tuple[str, bytes]] = []
    while offset < len(data):
        require(offset + 60 <= len(data), f"{label}: truncated ar header at {offset}")
        header = data[offset : offset + 60]
        require(header[58:60] == b"`\n", f"{label}: invalid ar header terminator at {offset}")
        raw_name = header[:16].decode("ascii").rstrip()
        if raw_name.endswith("/"):
            raw_name = raw_name[:-1]
        require(
            not raw_name.startswith("/") and not raw_name.startswith("#1/"),
            f"{label}: unsupported ar long name {raw_name!r}",
        )
        try:
            size = int(header[48:58].decode("ascii").strip())
        except ValueError as exc:
            raise VerifyError(f"{label}: invalid ar member size") from exc
        offset += 60
        require(offset + size <= len(data), f"{label}: truncated ar member {raw_name}")
        members.append((raw_name, data[offset : offset + size]))
        offset += size
        if offset % 2:
            offset += 1
    return members


def check_control_tar(path: str) -> dict[str, str]:
    fields: dict[str, str] = {}
    found_control = False
    try:
        with tarfile.open(path, "r:xz") as tf:
            for member in tf:
                name = norm_name(member.name)
                check_safe_path(name)
                check_root_owner(member, "control.tar.xz", name)
                if name == "":
                    require(member.isdir(), "control.tar.xz: root is not a directory")
                    continue
                require(member.isreg(), f"control.tar.xz: unsupported member {name}")
                if name == "control":
                    found_control = True
                    require(stat.S_IMODE(member.mode) == 0o644, "control.tar.xz: control mode is not 644")
                    handle = tf.extractfile(member)
                    require(handle is not None, "control.tar.xz: cannot read control")
                    text = handle.read().decode("utf-8")
                    for line in text.splitlines():
                        if ": " in line:
                            key, value = line.split(": ", 1)
                            fields[key] = value
                else:
                    require(name in {"postinst", "postrm", "prerm", "preinst"}, f"control.tar.xz: unexpected file {name}")
                    require(stat.S_IMODE(member.mode) == 0o755, f"control.tar.xz: {name} mode is not 755")
    except VerifyError:
        raise
    except Exception as exc:
        raise VerifyError(f"control.tar.xz: xz/tar read failed: {exc}") from exc
    require(found_control, "control.tar.xz: missing control")
    return fields


def check_deb(path: str, staging: str, arch: str, version: str, max_bytes: int) -> tuple[int, str]:
    label = os.path.basename(path)
    require(os.path.isfile(path), f"{label}: missing")
    size = os.path.getsize(path)
    require(size <= max_bytes, f"{label}: {size} bytes exceeds limit {max_bytes}")
    with open(path, "rb") as handle:
        ar_data = handle.read()
    members = parse_ar(ar_data, label)
    names = [name for name, _ in members]
    require(
        names == ["debian-binary", "control.tar.xz", "data.tar.xz"],
        f"{label}: ar members {names}, expected debian-binary, control.tar.xz, data.tar.xz",
    )
    payload = dict(members)
    require(payload["debian-binary"] == b"2.0\n", f"{label}: debian-binary is not '2.0\\n'")

    control_tmp = os.path.join(os.path.dirname(os.path.abspath(path)), f".verify-control-{os.getpid()}.tar.xz")
    data_tmp = os.path.join(os.path.dirname(os.path.abspath(path)), f".verify-data-{os.getpid()}.tar.xz")
    try:
        with open(control_tmp, "wb") as handle:
            handle.write(payload["control.tar.xz"])
        with open(data_tmp, "wb") as handle:
            handle.write(payload["data.tar.xz"])
        fields = check_control_tar(control_tmp)
        deb_arch = DEB_ARCH.get(arch, arch)
        require(fields.get("Package") == "chat-rune", f"{label}: control Package={fields.get('Package')!r}")
        require(fields.get("Version") == version, f"{label}: control Version={fields.get('Version')!r}, expected {version!r}")
        require(fields.get("Architecture") == deb_arch, f"{label}: control Architecture={fields.get('Architecture')!r}, expected {deb_arch!r}")
        for key in ("Maintainer", "Description", "Installed-Size"):
            require(bool(fields.get(key)), f"{label}: control missing {key}")
        try:
            require(int(fields["Installed-Size"]) > 0, f"{label}: control Installed-Size not positive")
        except ValueError as exc:
            raise VerifyError(f"{label}: control Installed-Size not an integer") from exc

        dir_infos, file_infos, contents, dirs, files = read_xz_tar(data_tmp, f"{label}:data.tar.xz")
        check_payload_matches_staging(staging, dir_infos, file_infos, contents, dirs, files, f"{label}:data.tar.xz")
        check_launchable(staging, contents, file_infos, f"{label}:data.tar.xz")
        return size, sha256_file(path)
    finally:
        for tmp in (control_tmp, data_tmp):
            try:
                os.unlink(tmp)
            except FileNotFoundError:
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", default="target/bundle")
    parser.add_argument("--arch", default=os.uname().machine)
    parser.add_argument("--version", required=True)
    parser.add_argument("--max-bytes", type=int, default=10_000_000)
    parser.add_argument("--deb", action="store_true", help="also validate the .deb")
    args = parser.parse_args()

    arch = norm_arch(args.arch)
    deb_arch = DEB_ARCH.get(arch, arch)
    out_dir = os.path.abspath(args.out_dir)
    staging = os.path.join(out_dir, f"chat-rune-linux-{arch}")
    require(os.path.isdir(staging), f"missing staging dir {staging}")
    check_staged_metadata(staging)

    tarxz = os.path.join(out_dir, f"chat-rune-linux-{arch}.tar.xz")
    size, digest = check_tar_xz(tarxz, staging, arch, args.max_bytes)
    print(f"OK {os.path.basename(tarxz)}: {size} bytes sha256={digest}")
    if args.deb:
        deb = os.path.join(out_dir, f"chat-rune_{args.version}_{deb_arch}.deb")
        size, digest = check_deb(deb, staging, arch, args.version, args.max_bytes)
        print(f"OK {os.path.basename(deb)}: {size} bytes sha256={digest}")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except VerifyError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        sys.exit(1)
