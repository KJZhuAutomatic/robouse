#!/usr/bin/env bash
# Keep the policy in the foreground so the calling terminal or tmux owns it.
set -euo pipefail
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
root_dir=$(cd "${VLA_JEPA_ROOT:-$repo/.cache/vla-jepa-3090}" && pwd)
export HF_HOME="$root_dir/huggingface" HF_HUB_OFFLINE=1
export HF_HUB_CACHE="$HF_HOME/hub"
export CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0}
export MUJOCO_GL=egl TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-4} MKL_NUM_THREADS=${MKL_NUM_THREADS:-4}

python_bin="$root_dir/env/bin/python"
port=${VLA_JEPA_PORT:-8000}
policy="$HF_HUB_CACHE/models--lerobot--VLA-JEPA-LIBERO/snapshots/735d9f692981e286ade093b5046627eda876e5d0"
qwen="$HF_HUB_CACHE/models--Qwen--Qwen3-VL-2B-Instruct/snapshots/89644892e4d85e24eaac8bacfd4f463576704203"
vjepa="$HF_HUB_CACHE/models--facebook--vjepa2-vitl-fpc64-256/snapshots/b3c1679b7c34d3255ef3547f27c7b226aefab26f"
"$python_bin" - "$port" "$policy" <<'PY'
import socket
import sys
from pathlib import Path

with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", int(sys.argv[1])))
if not (Path(sys.argv[2]) / "model.safetensors").is_file():
    raise SystemExit(f"Missing VLA-JEPA checkpoint in {sys.argv[2]}")

import torch

if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
    raise SystemExit("VLA-JEPA requires a CUDA device with bfloat16 support for this configuration.")
print(f"CUDA preflight: {torch.cuda.get_device_name(0)}, torch={torch.__version__}", flush=True)
PY

exec "$python_bin" "$repo/src/robouse/harnesses/vla/lerobot_server.py" \
    --host 127.0.0.1 --port "$port" -- \
    --policy.path="$policy" --policy.device=cuda \
    --policy.qwen_model_name="$qwen" --policy.jepa_encoder_name="$vjepa" \
    --env.type=libero --env.task=libero_spatial \
    --env.camera_name_mapping='{"agentview_image":"image","robot0_eye_in_hand_image":"image2"}' \
    --seed=1000
