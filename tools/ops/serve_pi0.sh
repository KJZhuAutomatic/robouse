#!/usr/bin/env bash
# Foreground launcher for the pinned LeRobot π0 LIBERO policy.
set -euo pipefail
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
root_dir=$(cd "${PI0_ROOT:-$repo/.cache/pi0-3090}" && pwd)
export HF_HOME="$root_dir/huggingface" HF_HUB_OFFLINE=1
export HF_HUB_CACHE="$HF_HOME/hub"
export CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0}
export MUJOCO_GL=egl TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-4} MKL_NUM_THREADS=${MKL_NUM_THREADS:-4}

python_bin="$root_dir/env/bin/python"
port=${PI0_PORT:-8000}
policy="$HF_HUB_CACHE/models--lerobot--pi0_libero_finetuned_v044/snapshots/45dcc8fc0e02601c8ccf0554fbd1d26a55070c1f"
tokenizer="$root_dir/paligemma-tokenizer"

"$python_bin" - "$port" "$policy" "$tokenizer" <<'PY'
import hashlib
import socket
import sys
from pathlib import Path

with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", int(sys.argv[1])))
# The pinned π0 loader can return a model even if it fails to read the weights.
with (Path(sys.argv[2]) / "model.safetensors").open("rb") as weights:
    digest = hashlib.file_digest(weights, "sha256").hexdigest()
if digest != "31633cfa2131c058ac1a00fddec9f5731ca17842af46d802cc75fea0f725a386":
    raise SystemExit("π0 checkpoint checksum mismatch")
if not (Path(sys.argv[3]) / "config.json").is_file():
    raise SystemExit(f"Missing prepared PaliGemma tokenizer in {sys.argv[3]}")

import torch

if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
    raise SystemExit("π0 requires a CUDA device with bfloat16 support for this deployment")
print(f"CUDA preflight: {torch.cuda.get_device_name(0)}, torch={torch.__version__}", flush=True)
PY

exec "$python_bin" "$repo/src/robouse/harnesses/vla/lerobot_server.py" \
    --host 127.0.0.1 --port "$port" --tokenizer-path "$tokenizer" -- \
    --policy.path="$policy" --policy.device=cuda --policy.dtype=bfloat16 \
    --policy.compile_model=false --policy.gradient_checkpointing=false --policy.n_action_steps=10 \
    --env.type=libero --env.task=libero_spatial \
    --env.camera_name_mapping='{"agentview_image":"image","robot0_eye_in_hand_image":"image2"}' \
    --seed=1000
