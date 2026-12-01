#!/usr/bin/env bash
# Foreground process; run inside tmux for a persistent, explicitly managed service.
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
SMOL_ROOT=${SMOLVLA_ROOT:-$REPO/.cache/smolvla-3090}
SMOL_ROOT=$(cd "$SMOL_ROOT" && pwd)
SMOL_PY=$SMOL_ROOT/env/bin/python
export HF_HOME="$SMOL_ROOT/huggingface"
export HF_HUB_CACHE="$HF_HOME/hub"
export HF_HUB_OFFLINE=1
export CUDA_VISIBLE_DEVICES=${CUDA_VISIBLE_DEVICES:-0}
export PYTHONUNBUFFERED=1
export TOKENIZERS_PARALLELISM=false
SMOL_CHECKPOINT=$("$SMOL_PY" - "$SMOL_ROOT/models.json" <<'PY'
import json, sys
from pathlib import Path
manifest = json.loads(Path(sys.argv[1]).read_text())
assert manifest['policy']['revision'] == '6721902bc4d61e50a3bfdb11dfb4cb626f05d102'
assert manifest['backbone']['revision'] == '4cde9d208e19519c36917aa170fffc7e381aa0ad'
print(manifest['policy']['snapshot'])
PY
)
"$SMOL_PY" - "${SMOLVLA_HOST:-127.0.0.1}" "${SMOLVLA_PORT:-8000}" <<'PY'
import ctypes, socket, sys
with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind((sys.argv[1], int(sys.argv[2])))
# NVML/nvidia-smi can succeed even when the host's CUDA/UVM driver has failed.
# Check the driver before the slower PyTorch import; never fall back to CPU.
driver = ctypes.CDLL('libcuda.so.1')
status = driver.cuInit(0)
if status:
    error = ctypes.c_char_p()
    driver.cuGetErrorName(status, ctypes.byref(error))
    name = error.value.decode() if error.value else 'unknown'
    raise SystemExit(f'CUDA driver preflight failed: {name} ({status}). Check host GPU/UVM status before restarting.')
import torch
assert torch.cuda.is_available(), 'CUDA unavailable: run this service with access to the NVIDIA device.'
value = torch.ones(1, device='cuda') + 1
assert value.item() == 2
print(f'CUDA preflight: {torch.cuda.get_device_name(0)}, torch={torch.__version__}, CUDA={torch.version.cuda}', flush=True)
PY
exec "$SMOL_PY" "$REPO/src/robouse/harnesses/vla/lerobot_server.py" \
    --host "${SMOLVLA_HOST:-127.0.0.1}" --port "${SMOLVLA_PORT:-8000}" -- \
    --policy.path="$SMOL_CHECKPOINT" --policy.device=cuda --policy.n_action_steps=10 \
    --env.type=libero --env.task=libero_10 \
    --env.camera_name_mapping='{"agentview_image":"image","robot0_eye_in_hand_image":"image2"}' \
    --seed=1000
