#!/usr/bin/env bash
# Install the LeRobot revision used by docs/vla.md without changing other environments.
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
SMOL_ROOT=${SMOLVLA_ROOT:-$REPO/.cache/smolvla-3090}
SMOL_COMMIT=e0d50211ef236143ae867228662b7dfaba554f02
SMOL_UV_VERSION=0.11.30
mkdir -p "$SMOL_ROOT/bin" "$SMOL_ROOT/downloads"
SMOL_ROOT=$(cd "$SMOL_ROOT" && pwd)
if [[ ! -x "$SMOL_ROOT/bin/uv" ]]; then
    curl --fail --location --silent --show-error --retry 3 \
        "https://github.com/astral-sh/uv/releases/download/$SMOL_UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz" \
        -o "$SMOL_ROOT/downloads/uv.tar.gz"
    tar --no-same-owner -xzf "$SMOL_ROOT/downloads/uv.tar.gz" -C "$SMOL_ROOT/downloads"
    install -m 755 "$SMOL_ROOT/downloads/uv-x86_64-unknown-linux-gnu/uv" "$SMOL_ROOT/bin/uv"
fi
[[ $("$SMOL_ROOT/bin/uv" --version) == "uv $SMOL_UV_VERSION"* ]]
if [[ ! -d "$SMOL_ROOT/lerobot/.git" ]]; then
    git init "$SMOL_ROOT/lerobot"
    git -C "$SMOL_ROOT/lerobot" remote add origin https://github.com/huggingface/lerobot.git
fi
if ! git -C "$SMOL_ROOT/lerobot" rev-parse --verify HEAD >/dev/null 2>&1; then
    git -C "$SMOL_ROOT/lerobot" fetch --depth 1 origin "$SMOL_COMMIT"
    git -C "$SMOL_ROOT/lerobot" checkout --detach "$SMOL_COMMIT"
fi
[[ $(git -C "$SMOL_ROOT/lerobot" rev-parse HEAD) == "$SMOL_COMMIT" ]]
git -C "$SMOL_ROOT/lerobot" diff --exit-code HEAD
export UV_CACHE_DIR="$SMOL_ROOT/uv-cache"
export UV_PYTHON_INSTALL_DIR="$SMOL_ROOT/python"
export UV_PROJECT_ENVIRONMENT="$SMOL_ROOT/env"
"$SMOL_ROOT/bin/uv" sync --project "$SMOL_ROOT/lerobot" \
    --python 3.12 --locked --extra smolvla --no-default-groups
"$SMOL_ROOT/bin/uv" pip check --python "$SMOL_ROOT/env/bin/python"
"$SMOL_ROOT/env/bin/python" -c 'from lerobot.configs.eval import EvalPipelineConfig; from lerobot.policies.factory import make_policy, make_pre_post_processors; from lerobot.envs.factory import make_env_pre_post_processors; print("LeRobot service imports OK")'
