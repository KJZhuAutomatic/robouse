# CaP-X LIBERO 模拟器环境配置计划

**目标**　在本机提供 `/root/.cache/robouse/capx-libero-venv/bin/python`，让现有 Robo Use 主程序能从本仓库启动 `capx_libero` worker，在任务自带种子上复现 8/8 个 oracle 成功的基线。复选框记录本机执行进度。

**安装前状态（2026-11-30）**　安装时 checkout 为 `a6b8e921`。8 个 Codex trial 均因缺少上述解释器在 episode 启动时退出，没有产生仿真步数。主环境为 `/home/miniconda3/robouse-envs/robouse`，已从本 checkout 以 editable 方式安装 Robo Use 0.6.1，使用 Python 3.12.16 和 MuJoCo 3.3.0。主机上的普通 LIBERO 已有自己的 `/root/.libero/config.yaml`。[历史运行记录](../../../runs/robouse-capx-libero-8-codex/run_log.jsonl) · [解释器选择逻辑](../../../src/robouse/config.py#L275)

**安装依据**　项目将这 8 题映射到 RoboHub 的 `runtimes/capx-libero`。仓库文档中 `97292732` 的 robosuite 1.5 示例适用于普通 `capx`。本计划取专用 runtime 的固定快照 `a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9`，沿用其 worker 依赖、渲染方式和安装顺序，将容器中的 `/opt` 路径映射到本机缓存。CaP-X API 代码由本 checkout 的 worker 加载。[套件文档](../../suites/capx.md#run-it-without-the-image) · [专用 Dockerfile](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/runtimes/capx-libero/Dockerfile) · [完整依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/runtimes/capx-libero/requirements-capx-libero.txt)

## 1. 确认本机前置条件，取得固定依赖

- [x] 在同一个 Bash 会话中依次执行各节。主机已具备 Linux x86_64、独立 CPython 3.12.13、OSMesa、libGL、GLib、Git、CA 证书和编译工具。核对解释器和目录后，将文件写入本套件专用缓存。安装阶段需要访问 PyPI、PyTorch CPU 索引和 GitHub（含 JAXLS 和 Panda 模型）。

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
CACHE=/root/.cache/robouse
RT=$CACHE/capx-libero
VENV=$CACHE/capx-libero-venv
PY=$VENV/bin/python
BASE=/root/.local/share/uv/python/cpython-3.12-linux-x86_64-gnu/bin/python3.12
MAIN=/home/miniconda3/robouse-envs/robouse/bin
cd "$REPO"
"$BASE" -c 'import ensurepip, sys; assert sys.version_info[:2] == (3, 12)'
"$MAIN/python" -c 'import mujoco, robouse; print(robouse.__version__, robouse.__file__, mujoco.__version__)'
mkdir -p "$RT/src"
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$RT/requirements-capx-libero.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/runtimes/capx-libero/requirements-capx-libero.txt" -o "$LOCK.part"
printf '%s  %s\n' c7c28952a8c33f9b83f11a7f54ba3d4bf3672c61fcf4ade0d4db5b99d45cb34d "$LOCK.part" | sha256sum -c -
mv "$LOCK.part" "$LOCK"
```

- [x] 取两个源码仓库到固定位置，并核对完整提交。后续以 editable 方式安装，两个目录需要长期保留。锁文件包含 MuJoCo 3.5.0、NumPy 1.26.4、SciPy 1.15.3、JAX 与 jaxlib 0.4.29，以及锁到 Git 提交的 JAXLS。

```bash
fetch_pin() {
    local dir=$1 url=$2 sha=$3
    if [[ ! -e "$dir" ]]; then git init -q "$dir"; fi
    [[ -d "$dir/.git" ]] || return 1
    if ! git -C "$dir" rev-parse --verify HEAD >/dev/null 2>&1; then
        git -C "$dir" fetch --depth 1 "$url" "$sha"
        git -C "$dir" checkout --detach FETCH_HEAD
    fi
    [[ $(git -C "$dir" rev-parse HEAD) == "$sha" ]] || return 1
    git -C "$dir" diff --quiet HEAD --
}
fetch_pin "$RT/src/robosuite" https://github.com/Max-Fu/robosuite.git a498b087d4bc5a3981e3d27030d09bc537a537f3
fetch_pin "$RT/src/LIBERO-PRO" https://github.com/uynitsuj/LIBERO-PRO.git 5368540790fde9a18584d64105ec5ac16d8926bd
```

## 2. 建立独立 worker，按镜像顺序安装

- [x] 首次安装时执行下面的创建命令。若目标目录已存在，先核对 `pyvenv.cfg`、Python 版本和路径。只有确认是本计划创建的半成品时，才跳过创建步骤并从失败的安装命令继续。

```bash
test ! -e "$VENV"
"$BASE" -m venv "$VENV"
(
export PIP_CONFIG_FILE=/dev/null  # 仅对本次安装禁用主机的 NVIDIA 额外索引
"$PY" -m pip --version
"$PY" -m pip install --no-deps -r "$LOCK"
"$PY" -m pip install --no-deps --retries 1 --timeout 15 \
    --index-url https://download.pytorch.org/whl/cpu 'torch==2.8.0+cpu' || \
    "$PY" -m pip install --no-deps 'https://download-r2.pytorch.org/whl/cpu/torch-2.8.0%2Bcpu-cp312-cp312-manylinux_2_28_x86_64.whl#sha256=cb9a8ba8137ab24e36bf1742cb79a1294bd374db570f09fc15a5e1318160db4e'
"$PY" -m pip install --no-deps 'pyroki @ git+https://github.com/chungmin99/pyroki.git@95afccc22658c461ab1042a048ae4e9c24bc2a47'
"$PY" -m pip install --no-deps -e "$RT/src/robosuite" -e "$RT/src/LIBERO-PRO"
"$PY" -m pip freeze --all > "$RT/installed.txt"
)
```

镜像中的普通 `requirements.txt` 属于主进程，`requirements-capx-libero-top.txt` 是生成完整锁时用的顶层清单。以上四条安装命令都使用目标解释器和 `--no-deps`，防止解析器替换专用 robosuite 或 MuJoCo。CPU Torch 用来读取 LIBERO 的初始状态，PyRoKi 用 CPU JAX 做逆运动学。

本机探测 PyTorch 主索引时 TLS 连接失败，备用的 PyTorch R2 索引和 wheel 地址均可访问。上面的备用命令限定同一个 CPython 3.12、Linux x86_64、`2.8.0+cpu` 构建，并让 pip 核对索引公布的 SHA-256。本机安装使用了该备用 wheel，pip 已校验其 SHA-256。[PyTorch CPU wheel 索引](https://download-r2.pytorch.org/whl/cpu/torch/)

## 3. 设置离屏渲染、LIBERO-PRO 资源和 Panda 缓存

- [x] 生成仅供本套件启动会话加载的环境文件。以后在新 shell 中执行 `source /root/.cache/robouse/capx-libero/runtime.env`，即可从主环境运行 `robouse`。worker 的解释器由 `ROBOUSE_CAPX_LIBERO_PYTHON` 单独选择。

```bash
cat > "$RT/runtime.env" <<EOF
export PATH="$MAIN:\$PATH"
export ROBOUSE_CAPX_LIBERO_PYTHON="$PY"
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
export JAX_PLATFORMS=cpu NUMBA_DISABLE_JIT=1
export JAX_COMPILATION_CACHE_DIR="$RT/jax-cache"
export JAX_PERSISTENT_CACHE_MIN_COMPILE_TIME_SECS=0 JAX_PERSISTENT_CACHE_MIN_ENTRY_SIZE_BYTES=0
export ROBOT_DESCRIPTIONS_CACHE="$RT/robot_descriptions"
export LIBERO_CONFIG_PATH="$RT/libero-config"
export TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1
EOF
source "$RT/runtime.env"
mkdir -p "$LIBERO_CONFIG_PATH" "$ROBOT_DESCRIPTIONS_CACHE" "$JAX_COMPILATION_CACHE_DIR"
BENCH=$RT/src/LIBERO-PRO/libero/libero
cat > "$LIBERO_CONFIG_PATH/config.yaml" <<EOF
benchmark_root: $BENCH
bddl_files: $BENCH/bddl_files
init_states: $BENCH/init_files
datasets: $RT/src/LIBERO-PRO/libero/datasets
assets: $BENCH/assets
EOF
```

- [x] 用 worker 解释器检查实际导入、资源和设备，拉取 Panda 模型。8 题直接使用固定 LIBERO-PRO 源码中的场景和初始状态。普通 LIBERO 的配置位于另一个目录，本套件的 `LIBERO_CONFIG_PATH` 必须指向上面新建的目录。

```bash
"$PY" - "$RT/src" <<'PY'
import sys
from pathlib import Path
import jax, libero, mujoco, robosuite, torch
from libero import benchmark
from libero.envs import OffScreenRenderEnv
from libero.utils import get_libero_path
from robot_descriptions.loaders.yourdfpy import load_robot_description

src = Path(sys.argv[1])
assert Path(libero.__file__).resolve().is_relative_to(src / "LIBERO-PRO")
assert Path(robosuite.__file__).resolve().is_relative_to(src / "robosuite")
assert mujoco.__version__ == "3.5.0" and torch.__version__ == "2.8.0+cpu"
assert jax.default_backend() == "cpu"
assert Path(get_libero_path("assets")).resolve() == src / "LIBERO-PRO/libero/libero/assets"
assert Path(get_libero_path("assets")).is_dir()
suite = benchmark.get_benchmark_dict()["libero_object_swap"]()
for idx in (0, 1, 2, 3, 5, 6, 7, 9):
    task = suite.get_task(idx)
    assert (Path(get_libero_path("bddl_files")) / task.problem_folder / task.bddl_file).is_file()
    assert len(suite.get_task_init_states(idx)) == 50, idx
assert load_robot_description("panda_description") is not None
PY
```

## 4. 从独立 worker 到主程序逐层验收

- [x] 先直接启动第 7 题（拿牛奶放进篮子）。这一步会真实创建场景、恢复初始状态并预热 JAX。预期出现该题指令、7 个特权 API 和 `max_steps=4000`。worker 会捕获 IK 预热异常，因此还要检查日志，并通过下一步的真抓取验证。

```bash
WORKER=$REPO/src/robouse/backends/capx/worker.py
"$PY" "$WORKER" libero:libero_object_swap:7 1 2>&1 | tee "$RT/smoke.log"
if grep -Fq 'IK warm-up skipped' "$RT/smoke.log"; then
    echo '请先检查 smoke.log 中的 Panda 或 JAX 错误' >&2
    exit 1
fi
```

- [x] 用主环境运行同一题的 oracle，输出到新的验收目录。检查 CLI 摘要中的 `reward=1`、`steps>0` 和 `exception=null`，并在 trial 的 `artifacts` 中确认场景画面可读。保留 worker 的 stderr，便于定位失败。单纯执行 `robouse doctor` 无法覆盖这个专用 worker。[worker 冒烟入口](../../../src/robouse/backends/capx/worker.py#L284) · [第 7 题任务定义](../../../tasks/capx-libero/capx-libero-object-swap-7/task.md#L34)

```bash
CHECK=$(mktemp -d "$REPO/runs/capx-libero-install-check.XXXXXXXX")
export ROBOUSE_CAPX_LIBERO_QUIET=0
"$MAIN/robouse" run --task tasks/capx-libero/capx-libero-object-swap-7 \
    --harness oracle --out "$CHECK/single"
```

- [x] 单题通过后，串行运行本套件的全部 8 题。按任务 ID、奖励、有效步数和异常字段验收。保留生成的 `run_log.jsonl`、trial 的 `result.json` 和失败时的 `episode/server.log`。如需比对项目的负对照，在另一个输出目录用 `--harness noop` 运行相同套件，预期正常结束且 0/8 成功。[项目公布的基线](../../suites.md#L179)

```bash
"$MAIN/robouse" run-many --tasks "$REPO/tasks/capx-libero" \
    --harness oracle --concurrency 1 --out "$CHECK/suite"
"$MAIN/python" - "$CHECK/suite/run_log.jsonl" <<'PY'
import json, sys
from pathlib import Path
rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
expected = {f"capx-libero-object-swap-{i}" for i in (0, 1, 2, 3, 5, 6, 7, 9)}
assert len(rows) == 8 and {r["task"] for r in rows} == expected
assert all(r["reward"] == 1 and r["exception"] is None and r["steps"] > 0 for r in rows)
print("capx-libero oracle 8/8")
PY
```

**失败时从对应阶段恢复。** 下载中断可用相同锁和提交重试；若包索引缺少某个固定版本，改从提供相同版本的源或已校验的本地制品安装。若 `libero_object_swap` 不存在，检查 worker 实际导入的 `libero.__file__` 和专用 YAML。若场景初始化或渲染失败，检查 OSMesa 两个环境变量及 `episode/server.log`；若 IK 失败，检查 Panda 模型是否成功加载、JAX 是否使用 CPU 以及缓存目录是否可写。验收结果和之前的 Codex 批次使用各自的输出目录。

## 本机验收结果（2026-11-30）

安装时已记录 8/8 个 oracle 任务通过。独立安装验收目录已清理，逐题 oracle 步数未保留在本计划中。

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/capx-libero` 的 **8/8 题**，**8/8 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。同一日志共 16 行。前 8 行是安装前因缺少 worker 解释器而退出的启动记录，均无仿真步数。后 8 行对应安装后 8 个不同任务，均以 `done` 结束。上述覆盖和得分按后 8 行统计。[全套运行日志](../../../runs/robouse-capx-libero-8-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-capx-libero-8-codex/capx-libero-object-swap-3__codex__8852f7/result.json)
