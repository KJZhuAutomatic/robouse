#!/usr/bin/env bash
# Run in the foreground, or under the project's dedicated tmux session.
set -euo pipefail
repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
root_dir=${MOLMOACT2_ROOT:-$repo/.cache/molmoact2-3090}
root_dir=$(cd "$root_dir" && pwd)
export HF_HOME="$root_dir/huggingface" HF_HUB_OFFLINE=1
export HF_HUB_CACHE="$HF_HOME/hub"
export CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0}
export TOKENIZERS_PARALLELISM=false PYTHONUNBUFFERED=1
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-4} MKL_NUM_THREADS=${MKL_NUM_THREADS:-4}
policy="$root_dir/checkpoints/MolmoAct2-LIBERO-LeRobot/f0c5a9567c2b72faadec901e16e055c8b098c2f5"
python_bin="$root_dir/env/bin/python"
"$python_bin" - "${MOLMOACT2_PORT:-8000}" "$policy" <<'PY'
import socket
import sys
from pathlib import Path

import torch

with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", int(sys.argv[1])))
if not (Path(sys.argv[2]) / "model.safetensors").is_file():
    raise SystemExit(f"Missing MolmoAct2 checkpoint in {sys.argv[2]}")
if not torch.cuda.is_available() or not torch.cuda.is_bf16_supported():
    raise SystemExit("MolmoAct2 requires a CUDA device with bfloat16 support.")
print(f"CUDA preflight: {torch.cuda.get_device_name(0)}, torch={torch.__version__}", flush=True)
PY
exec "$python_bin" "$repo/src/robouse/harnesses/vla/lerobot_server.py" \
    --host 127.0.0.1 --port "${MOLMOACT2_PORT:-8000}" -- \
    --policy.path="$policy" --policy.device=cuda --policy.dtype=bfloat16 \
    --policy.inference_action_mode=continuous --policy.enable_inference_cuda_graph=true \
    --policy.per_episode_seed=true --policy.eval_seed=1000 --policy.n_action_steps=10 \
    --env.type=libero --env.task=libero_spatial \
    --env.camera_name_mapping='{"agentview_image":"image","robot0_eye_in_hand_image":"wrist_image"}' \
    --seed=1000
