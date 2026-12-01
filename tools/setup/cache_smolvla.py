#!/usr/bin/env python3
"""Cache immutable SmolVLA snapshots, including the tokenizer's default Hub reference."""

import argparse
import hashlib
import json
import os
from pathlib import Path

from huggingface_hub import snapshot_download

MODELS = {
    "policy": ("HuggingFaceVLA/smolvla_libero", "6721902bc4d61e50a3bfdb11dfb4cb626f05d102"),
    "backbone": ("HuggingFaceTB/SmolVLM2-500M-Instruct", "4cde9d208e19519c36917aa170fffc7e381aa0ad"),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--root",
        type=Path,
        default=Path(os.environ.get("SMOLVLA_ROOT", Path(__file__).resolve().parents[2] / ".cache/smolvla-3090")),
    )
    args = parser.parse_args()
    root = args.root.resolve()
    cache = root / "huggingface/hub"
    manifest = {}
    for role, (repo_id, revision) in MODELS.items():
        snapshot = Path(
            snapshot_download(repo_id, revision=revision, cache_dir=cache, max_workers=4, ignore_patterns=["onnx/**"])
        )
        if snapshot.name != revision:
            raise RuntimeError(f"Unexpected revision: {snapshot}")
        # The checkpoint's unmodified tokenizer config names a repo ID, not a path.
        # Pin its default lookup to the already downloaded immutable revision.
        ref = snapshot.parent.parent / "refs/main"
        ref.parent.mkdir(parents=True, exist_ok=True)
        ref.with_suffix(".tmp").write_text(revision, encoding="utf-8")
        os.replace(ref.with_suffix(".tmp"), ref)
        files = []
        for path in sorted(snapshot.rglob("*")):
            if not path.is_file():
                continue
            digest = hashlib.sha256()
            with path.open("rb") as stream:
                for chunk in iter(lambda: stream.read(8 << 20), b""):
                    digest.update(chunk)
            files.append(
                {"path": str(path.relative_to(snapshot)), "bytes": path.stat().st_size, "sha256": digest.hexdigest()}
            )
        manifest[role] = {"repo_id": repo_id, "revision": revision, "snapshot": str(snapshot), "files": files}
        print(f"Cached {role}: {snapshot} ({len(files)} files)", flush=True)
    path = root / "models.json"
    path.with_suffix(".tmp").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    os.replace(path.with_suffix(".tmp"), path)
    print(path, flush=True)


if __name__ == "__main__":
    main()
