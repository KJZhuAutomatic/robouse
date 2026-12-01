#!/usr/bin/env bash
# Start in the foreground so the project tmux session owns the policy process.
set -euo pipefail
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
root_dir=$(cd "${EVO1_ROOT:-$repo/.cache/evo1-3090}" && pwd)
export HF_HOME="$root_dir/huggingface" HF_HUB_OFFLINE=1
export HF_HUB_CACHE="$HF_HOME/hub"
export CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0}
export MUJOCO_GL=egl TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-4} MKL_NUM_THREADS=${MKL_NUM_THREADS:-4}

python_bin="$root_dir/env/bin/python"
port=${EVO1_PORT:-8000}
policy="$HF_HUB_CACHE/models--zuoxingdong--evo1_libero/snapshots/515921f4a2c1d3f3ad523721eafa26fdf2af315b"
backbone_ref="$HF_HUB_CACHE/models--OpenGVLab--InternVL3-1B-hf/refs/main"
"$python_bin" - "$port" "$policy" "$backbone_ref" <<'PY'
import socket
import sys
from pathlib import Path

with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", int(sys.argv[1])))
if not (Path(sys.argv[2]) / "model.safetensors").is_file():
    raise SystemExit(f"Missing EVO1 checkpoint in {sys.argv[2]}")
backbone = Path(sys.argv[3])
if not backbone.is_file() or backbone.read_text().strip() != "014c0583a0d4bedf29fbe2dbff4f865eb998e171":
    raise SystemExit(f"Expected pinned InternVL3-1B-hf revision in {backbone}")

import torch

if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
    raise SystemExit("EVO1 requires a CUDA device with bfloat16 support.")
print(f"CUDA preflight: {torch.cuda.get_device_name(0)}, torch={torch.__version__}", flush=True)
PY

exec "$python_bin" "$repo/src/robouse/harnesses/vla/lerobot_server.py" \
    --host 127.0.0.1 --port "$port" -- \
    --policy.path="$policy" --policy.device=cuda --policy.n_action_steps=10 \
    --policy.use_amp=true --policy.vlm_dtype=bfloat16 --policy.use_flash_attn=false \
    --policy.enable_gradient_checkpointing=false --policy.postprocess_action_dim=7 \
    --policy.binarize_gripper=true --policy.gripper_threshold=0.0 \
    --policy.gripper_below_threshold_value=-1.0 --policy.gripper_above_threshold_value=1.0 \
    --env.type=libero --env.task=libero_spatial \
    --env.camera_name_mapping='{"agentview_image":"image","robot0_eye_in_hand_image":"image2"}' \
    --seed=1000
