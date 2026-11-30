# CaP-X（capx）后端安装与两任务验收计划

**目标**　在 `/root/.cache/robouse/capx-venv/bin/python` 建立普通 CaP-X 的 Python 3.12 worker，由现有 Robo Use 主环境启动。验收选单臂叠方块和双臂抬锅，各运行一次本地 oracle。源码、模型、JAX 缓存和启动配置保存在 `/root/.cache/robouse/capx/`，验收产物写入仓库的 `runs/capx-install-check.*/`。[套件安装说明](../../suites/capx.md#run-it-without-the-image) · [解释器选择逻辑](../../../src/robouse/config.py#L275)

**制订时状态（2026-11-30）**　本机 checkout 为 `a6b8e921`，主环境 Robo Use 0.6.1 使用 Python 3.12.16。普通 `capx` 有 35 个固定布局，当时尚未安装专用 worker。已有的 `capx-libero` 使用另一版 robosuite（1.4.0）。两者都用同一提交的 Panda 模型，本计划从本地 Git 对象复制该模型，普通 `capx` 的 robosuite、解释器和缓存各用独立目录。[套件范围](../../suites/capx.md) · [已纳入项目的 CaP-X 代码](../../../src/robouse/backends/capx/capx_upstream/VENDORED.md)

## 1. 准备固定版本和本机目录

- [x] 在同一 Bash 会话顺序执行以下各节。本机已有持久 CPython 3.12.13、uv、Git、CA 证书、C 编译工具链、OSMesa、libGL 和 GLib。安装时需要访问 PyPI 和 GitHub。`pyliblzfse==0.4.1` 在本机平台从源码构建。[RoboHub 普通 capx 配方](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/runtimes/capx/Dockerfile) · [pyliblzfse 发布文件](https://pypi.org/project/pyliblzfse/0.4.1/#files)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
BASE=/root/.local/share/uv/python/cpython-3.12.13-linux-x86_64-gnu/bin/python3.12
UV=/root/.local/bin/uv
CACHE=/root/.cache/robouse
RT=$CACHE/capx
VENV=$CACHE/capx-venv
PY=$VENV/bin/python
SRC=$RT/src/robosuite
LOCK=$RT/requirements-capx.txt
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
ROBOSUITE_SHA=97292732ed909ac3ae116579fb768607034a4dbd
PYROKI_SHA=95afccc22658c461ab1042a048ae4e9c24bc2a47
cd "$REPO"
"$MAIN/robouse" --version
"$BASE" -I -c 'import sys; assert sys.version_info[:3] == (3, 12, 13)'
mkdir -p "$RT/src" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/capx-install-check.XXXXXXXX")
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/runtimes/capx/requirements-capx.txt" -o "$LOCK.part"
printf '%s  %s\n' d2d86c958d4a8df39849c1ccc7cadc7425d9bffa08e6fd42d95026fa2881953c "$LOCK.part" | sha256sum -c -
mv "$LOCK.part" "$LOCK"
```

- [x] 获取 CaP-X 作者的 robosuite 1.5.1 fork。下面的函数也用于固定 Panda 模型。已有 checkout 会核对 HEAD 和跟踪文件，再继续执行。项目内已随附 `53e9966` 版 CaP-X 的任务代码。[robosuite 固定提交](https://github.com/uynitsuj/robosuite/tree/97292732ed909ac3ae116579fb768607034a4dbd)

```bash
checkout_pin() {
    local dir=$1 source=$2 commit=$3
    if [[ ! -e "$dir" ]]; then git init -q "$dir"; fi
    test -d "$dir/.git"
    if ! git -C "$dir" rev-parse --verify HEAD >/dev/null 2>&1; then
        git -C "$dir" fetch --depth 1 "$source" "$commit"
        git -C "$dir" checkout -q --detach FETCH_HEAD
    fi
    test "$(git -C "$dir" rev-parse HEAD)" = "$commit"
    git -C "$dir" diff --quiet HEAD --
}
checkout_pin "$SRC" https://github.com/uynitsuj/robosuite.git "$ROBOSUITE_SHA"
```

## 2. 安装 worker 并设置启动环境

- [x] 按镜像顺序先安装完整锁，再装固定 PyRoKi，最后 editable 安装 robosuite，长期保留 `$SRC`。三次安装都用 `--no-deps`。完整锁固定了 85 个 PyPI 包及一个 Git 依赖 JAXLS，包含 MuJoCo 3.5.0、JAX/jaxlib 0.4.29、NumPy 1.26.4、SciPy 1.15.3 和 headless OpenCV。[官方完整依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/runtimes/capx/requirements-capx.txt)

```bash
if [[ ! -e "$VENV" ]]; then "$UV" venv --python "$BASE" "$VENV"; fi
"$PY" -I -c 'import sys; assert sys.prefix == sys.argv[1] and sys.version_info[:2] == (3, 12)' "$VENV"
"$UV" pip install --python "$PY" --no-deps -r "$LOCK"
"$UV" pip install --python "$PY" --no-deps "pyroki @ git+https://github.com/chungmin99/pyroki.git@$PYROKI_SHA"
"$UV" pip install --python "$PY" --no-deps -e "$SRC"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
```

- [x] 保存启动配置。以后在新 Bash 会话执行 `source /root/.cache/robouse/capx/runtime.env`，即可用主环境的 `robouse` 调起独立 worker。OSMesa 负责无显示器渲染，PyRoKi 使用 CPU，JAX 将编译结果保存在套件目录。

```bash
cat > "$RT/runtime.env" <<EOF
export PATH="$MAIN:\$PATH"
export ROBOUSE_CAPX_PYTHON="$PY"
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
export NUMBA_DISABLE_JIT=1 JAX_PLATFORMS=cpu
export JAX_COMPILATION_CACHE_DIR="$RT/jax-cache"
export JAX_PERSISTENT_CACHE_MIN_COMPILE_TIME_SECS=0 JAX_PERSISTENT_CACHE_MIN_ENTRY_SIZE_BYTES=0
export ROBOT_DESCRIPTIONS_CACHE="$RT/robot_descriptions"
unset ROBOT_DESCRIPTION_COMMIT
EOF
source "$RT/runtime.env"
mkdir -p "$ROBOT_DESCRIPTIONS_CACHE" "$JAX_COMPILATION_CACHE_DIR"
"$MAIN/python" -I -c 'from robouse import config; import sys; assert str(config.sim_python("capx", "capx")) == sys.argv[1]' "$PY"
```

## 3. 校验依赖、加载模型并预热逆运动学

- [x] 从已有 `capx-libero` 模型库取固定提交到新缓存。若本地未保存该对象，则从模型作者的仓库获取。用 worker 核对每项锁定版本、两个 VCS 依赖的实际提交、robosuite 导入路径、Panda URDF、CPU 和离屏上下文。[Panda 版本依据](https://github.com/robot-descriptions/robot_descriptions.py/blob/v1.22.0/robot_descriptions/_repositories.py#L132)

```bash
PANDA_SHA=d0d9098d752014aec3725b07766962acf06c5418
MODEL=$ROBOT_DESCRIPTIONS_CACHE/example-robot-data
MODEL_SOURCE=$CACHE/capx-libero/robot_descriptions/example-robot-data
if ! git -C "$MODEL_SOURCE" cat-file -e "$PANDA_SHA^{commit}" 2>/dev/null; then
    MODEL_SOURCE=https://github.com/Gepetto/example-robot-data.git
fi
checkout_pin "$MODEL" "$MODEL_SOURCE" "$PANDA_SHA"
"$PY" -I - "$LOCK" "$SRC" "$MODEL" "$PYROKI_SHA" <<'PY'
import json, sys
from importlib.metadata import distribution, version
from pathlib import Path
import jax, jaxls, mujoco, pyroki, robosuite
from robot_descriptions import panda_description
from robot_descriptions.loaders.yourdfpy import load_robot_description

lock, src, model = map(Path, sys.argv[1:4])
commits = {"pyroki": sys.argv[4]}
for line in lock.read_text().splitlines():
    if not line or line.startswith("#"):
        continue
    if " @ " in line:
        name, ref = line.split(" @ ")
        commits[name] = ref.rsplit("@", 1)[1]
    else:
        name, pin = line.split("==")
        assert version(name) == pin, (name, version(name), pin)
for name, commit in commits.items():
    record = json.loads(distribution(name).read_text("direct_url.json"))
    assert record["vcs_info"]["commit_id"] == commit, (name, record)
assert robosuite.__version__ == "1.5.1" and Path(robosuite.__file__).resolve().is_relative_to(src)
assert Path(panda_description.URDF_PATH).resolve() == model / "robots/panda_description/urdf/panda.urdf"
assert load_robot_description("panda_description") is not None
assert jax.default_backend() == "cpu"
context = mujoco.GLContext(64, 64)
context.make_current()
context.free()
print("worker imports, Panda, JAX CPU and OSMesa OK")
PY
```

- [x] 按镜像做法提前编译单臂和双臂 API 用到的 IK 求解器。这一步只计算逆运动学，不创建 episode。`_warm_ik()` 会把异常写到 stderr，再正常返回。若日志出现 `IK warm-up skipped`，先按该行异常检查模型或 JAX 依赖，再继续验收。[worker 预热实现](../../../src/robouse/backends/capx/worker.py#L135)

```bash
WORKER=$REPO/src/robouse/backends/capx/worker.py
env OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 "$PY" -I - "$WORKER" <<'PY' 2>&1 | tee "$CHECK/warm-ik.log"
import runpy, sys
runpy.run_path(sys.argv[1])["Worker"]._warm_ik()
PY
if grep -Fq 'IK warm-up skipped' "$CHECK/warm-ik.log"; then exit 1; fi
```

## 4. 只验收两个任务

| 任务 | 验证能力 | 布局种子 | 步数上限 |
|---|---|---:|---:|
| [capx-cube-stack-s1](../../../tasks/capx/capx-cube-stack-s1/task.md) | 单臂抓取红方块，叠在绿方块上并松手。项目本地安装示例使用此题 | 1 | 1500 |
| [capx-two-arm-lift-s1](../../../tasks/capx/capx-two-arm-lift-s1/task.md) | 两只 Panda 各抓住一个锅柄并协作抬起，覆盖双臂控制接口 | 1 | 5000 |

- [x] 从主环境运行以下命令。两题各用原任务的种子 1，串行、各一次、零重试。保留 worker 的 stderr，启动或渲染失败时查看对应 trial 的 `episode/server.log`。

```bash
export ROBOUSE_CAPX_QUIET=0
"$MAIN/robouse" run-many --tasks "$REPO/tasks/capx" --harness oracle \
    --include capx-cube-stack-s1 --include capx-two-arm-lift-s1 \
    --seed 1 --epochs 1 --concurrency 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** 两题均须在预算内完成，oracle 发出 `done` 后，主程序静置 10 步再调用上游 `task_completed()`。每题须同时满足 verifier 得分 1、最终判定成功、无异常，并能从本次 trial 的录像解码一帧场景图像。[后端判分](../../../src/robouse/backends/capx/backend.py#L199) · [episode 结果字段](../../../src/robouse/core/session.py#L591)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path
import imageio.v2 as imageio
import numpy as np

out = Path(sys.argv[1])
limits = {"capx-cube-stack-s1": 1500, "capx-two-arm-lift-s1": 5000}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == {f"{task}@seed1" for task in limits}, rows
for row in rows:
    task = row["task"].removesuffix("@seed1")
    trial = out / row["trial"]
    result = json.loads((trial / "result.json").read_text())
    episode = trial / "episode"
    ep = json.loads((episode / "result.json").read_text())
    assert row["exception"] is None and row["reward"] == 1 and row["outcome"] == "done", row
    assert result["status"] == "completed" and result["verifier_result"]["rewards"]["reward"] == 1, task
    assert ep["task"] == task and ep["seed"] == 1 and ep["success_mode"] == "final", ep
    assert ep["outcome"] == "done" and ep["success"] is True and ep["judge_detail"]["success"] is True, ep
    assert 0 < row["steps"] == ep["steps_used"] <= ep["max_steps"] == limits[task], ep
    with imageio.get_reader(str(episode / "recording.mp4"), format="FFMPEG") as video:
        frame = video.get_data(0)
    assert frame.ndim == 3 and frame.shape[2] == 3 and np.any(frame != frame[0, 0]), task
    print(task, "reward=1", f"steps={row['steps']}/{limits[task]}", frame.shape)
PY
```

**制订时已验证**　已校验官方锁的 SHA-256、本机 Panda 模型的 Git 提交，并以主环境的 `run-many --dry-run` 确认上述两个任务共 2 个 trial、并发 1、重试 0。

## 本机安装验收（2026-11-30）

种子 1 下，`capx-cube-stack-s1` 使用 217/1500 步，`capx-two-arm-lift-s1` 使用 504/5000 步。两题均以 `done` 结束，`reward=1`、最终判分成功且无异常。IK 预热日志未见跳过提示，两段录像均可解码出 512 × 512 的非单色 RGB 首帧。[Oracle 逐题日志](../../../runs/capx-install-check.0ngyQgA4/oracle/run_log.jsonl) · [IK 预热日志](../../../runs/capx-install-check.0ngyQgA4/warm-ik.log)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/capx` 的 **35/35 题**，**29/35 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。5 个 `capx-spill-wipe` 布局（s1 至 s5）均为 `done`、零分，`capx-two-arm-handover-s3` 以 `gave_up` 结束。[全套运行日志](../../../runs/robouse-capx-35-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-capx-35-codex/capx-cube-lifting-s4__codex__62e7f0/result.json)
