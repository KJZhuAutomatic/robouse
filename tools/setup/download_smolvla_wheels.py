#!/usr/bin/env python3
"""Download unfinished SmolVLA wheels from the unchanged author lock; never install."""

import argparse
import concurrent.futures
import fcntl
import hashlib
import json
import os
import platform
import re
import subprocess
import sys
import tomllib
from pathlib import Path
from urllib.parse import unquote, urlsplit

COMMIT = "e0d50211ef236143ae867228662b7dfaba554f02"
HOSTS = {"files.pythonhosted.org", "download.pytorch.org", "download-r2.pytorch.org"}
REPO = Path(__file__).resolve().parents[2]


def normalize(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def compatible(filename):
    """Conservative CPython 3.12/glibc Linux x86_64 wheel tag check."""
    _, python_tags, abi_tags, platform_tags = filename[:-4].rsplit("-", 3)
    python_ok = False
    for python_tag in python_tags.split("."):
        for abi_tag in abi_tags.split("."):
            if python_tag == "cp312" and abi_tag in {"cp312", "abi3", "none"}:
                python_ok = True
            if python_tag == "py3" and abi_tag == "none":
                python_ok = True
            match = re.fullmatch(r"cp3(\d+)", python_tag)
            if match and 2 <= int(match[1]) <= 12 and abi_tag == "abi3":
                python_ok = True
    if not python_ok:
        return False
    glibc = tuple(map(int, os.confstr("CS_GNU_LIBC_VERSION").split()[1].split(".")))
    aliases = {"manylinux1_x86_64": (2, 5), "manylinux2010_x86_64": (2, 12), "manylinux2014_x86_64": (2, 17)}
    for tag in platform_tags.split("."):
        if tag in {"any", "linux_x86_64"} or (tag in aliases and aliases[tag] <= glibc):
            return True
        match = re.fullmatch(r"manylinux_(\d+)_(\d+)_x86_64", tag)
        if match and (int(match[1]), int(match[2])) <= glibc:
            return True
    return False


def select_wheels(root, setup_log):
    checkout = root / "lerobot"
    head = subprocess.check_output(["git", "-C", str(checkout), "rev-parse", "HEAD"], text=True).strip()
    if head != COMMIT:
        raise ValueError("LeRobot checkout is not the fixed author commit")
    lock_bytes = (checkout / "uv.lock").read_bytes()
    official = subprocess.check_output(["git", "-C", str(checkout), "show", f"{COMMIT}:uv.lock"])
    if lock_bytes != official:
        raise ValueError("uv.lock differs from the fixed author commit")
    log = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", setup_log.read_text())
    # The Python interpreter also emits these lines, with an extra '(download)'.
    started = {normalize(name) for name in re.findall(r"^\s*Downloading ([\w.-]+) \([\d.]+[KMGT]?i?B\)", log, re.M)}
    finished = {normalize(name) for name in re.findall(r"^\s*Downloaded ([\w.-]+)(?:\s|$)", log, re.M)}
    pending = started - finished
    packages = tomllib.loads(lock_bytes.decode())["package"]
    selected = []
    for name in sorted(pending):
        candidates = []
        for package in packages:
            if normalize(package["name"]) != name:
                continue
            version = package["version"]
            if name in {"torch", "torchvision"} and not version.endswith("+cu128"):
                continue
            for wheel in package.get("wheels", []):
                url = urlsplit(wheel["url"])
                filename = unquote(url.path.rsplit("/", 1)[-1])
                if not re.fullmatch(r"[A-Za-z0-9_.+-]+\.whl", filename) or ".." in filename:
                    raise ValueError(f"Unsafe wheel filename for {name}")
                if not compatible(filename):
                    continue
                if (
                    url.scheme != "https"
                    or url.hostname not in HOSTS
                    or url.port not in {None, 443}
                    or url.username is not None
                    or url.password is not None
                    or url.query
                    or url.fragment
                ):
                    raise ValueError(f"Non-official or credential-bearing wheel URL for {name}")
                identity = filename[:-4].rsplit("-", 3)[0].split("-")
                if normalize(identity[0]) != name or identity[1] != version:
                    raise ValueError(f"Wheel identity does not match lock entry for {name}")
                if not re.fullmatch(r"sha256:[0-9a-f]{64}", wheel["hash"]):
                    raise ValueError(f"Missing SHA256 in lock entry for {name}")
                candidates.append(
                    {
                        "name": name,
                        "version": version,
                        "filename": filename,
                        "url": wheel["url"],
                        "sha256": wheel["hash"].split(":")[1],
                        "size": wheel.get("size"),
                        "status": "pending",
                    }
                )
        if len(candidates) != 1:
            raise ValueError(f"Expected one compatible locked wheel for {name}, found {len(candidates)}")
        selected.append(candidates[0])
    return selected, hashlib.sha256(lock_bytes).hexdigest()


def download(wheel, wheelhouse):
    target = wheelhouse / wheel["filename"]
    log_path = wheelhouse / "logs" / f"{wheel['name']}.log"
    if target.exists():
        if digest(target) != wheel["sha256"]:
            raise ValueError(f"Existing wheel has wrong SHA256: {target.name}")
        log_path.write_text("Existing wheel verified against uv.lock SHA256.\n")
        return "verified_existing"
    partial = target.with_name(target.name + ".part")
    # One curl process per wheel avoids uv's shared HTTP/2 download connection.
    command = [
        "curl",
        "--http1.1",
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--max-redirs",
        "0",
        "--proto",
        "=https",
        "--retry",
        "3",
        "--connect-timeout",
        "30",
        "--continue-at",
        "-",
        "--output",
        str(partial),
        "--write-out",
        "http_code=%{http_code} bytes=%{size_download} seconds=%{time_total}\n",
        wheel["url"],
    ]
    with log_path.open("a") as log:
        log.write(f"Downloading {wheel['filename']} from {urlsplit(wheel['url']).hostname}\n")
        log.flush()
        result = subprocess.run(command, stdout=log, stderr=log)
        if result.returncode:
            raise RuntimeError(f"curl failed for {wheel['name']} (exit {result.returncode}; see {log_path})")
        if wheel["size"] is not None and partial.stat().st_size != wheel["size"]:
            raise ValueError(f"Size mismatch for {wheel['name']}; retained .part for inspection")
        if digest(partial) != wheel["sha256"]:
            raise ValueError(f"SHA256 mismatch for {wheel['name']}; retained .part for inspection")
        partial.replace(target)
        log.write("Verified uv.lock SHA256; wheel ready.\n")
    return "downloaded_verified"


def write_manifest(path, manifest):
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(manifest, indent=2) + "\n")
    temporary.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(os.environ.get("SMOLVLA_ROOT", REPO / ".cache/smolvla-3090")))
    parser.add_argument("--setup-log", type=Path, required=True, help="Log from this uv sync attempt")
    parser.add_argument("--jobs", type=int, choices=range(4, 7), default=4)
    parser.add_argument(
        "--dry-run", action="store_true", help="Validate lock and print selection without writing or downloading"
    )
    args = parser.parse_args()
    if (
        sys.implementation.name != "cpython"
        or sys.version_info[:2] != (3, 12)
        or sys.platform != "linux"
        or platform.machine() != "x86_64"
    ):
        parser.error("Run with the dedicated CPython 3.12 interpreter on Linux x86_64")
    root, setup_log = args.root.expanduser().resolve(), args.setup_log.expanduser().resolve()
    wheels, lock_hash = select_wheels(root, setup_log)
    # Begin the large CUDA/Torch wheels first to avoid a long final download.
    wheels.sort(key=lambda wheel: wheel["size"] if wheel["size"] is not None else float("inf"), reverse=True)
    for wheel in wheels:
        print(f"{wheel['name']}=={wheel['version']}  {wheel['filename']}", flush=True)
    print(f"Selected {len(wheels)} unfinished wheels; concurrency {args.jobs}.", flush=True)
    if args.dry_run:
        return 0
    wheelhouse = root / "wheelhouse"
    (wheelhouse / "logs").mkdir(parents=True, exist_ok=True)
    with (wheelhouse / ".download.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        manifest = {"lerobot_commit": COMMIT, "lock_sha256": lock_hash, "setup_log": str(setup_log), "wheels": wheels}
        manifest_path = wheelhouse / "download-manifest.json"
        write_manifest(manifest_path, manifest)
        errors = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as executor:
            tasks = {executor.submit(download, wheel, wheelhouse): wheel for wheel in wheels}
            for task in concurrent.futures.as_completed(tasks):
                wheel = tasks[task]
                try:
                    wheel["status"] = task.result()
                    print(f"Verified {wheel['name']}=={wheel['version']}", flush=True)
                except Exception as error:
                    wheel["status"], wheel["error"] = "failed", str(error)
                    errors.append(str(error))
                    print(str(error), file=sys.stderr, flush=True)
                write_manifest(manifest_path, manifest)
        if errors:
            return 1
        requirements = wheelhouse / "requirements.txt"
        temporary = requirements.with_suffix(".txt.tmp")
        temporary.write_text("".join(f"{w['name']}=={w['version']} --hash=sha256:{w['sha256']}\n" for w in wheels))
        temporary.replace(requirements)
        print(f"All wheels verified. Requirements: {requirements}", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
