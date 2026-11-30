# RLE-Bench（rlebench）后端安装与两任务验收计划

**目标**　在 `/root/.cache/robouse/rlebench-venv/bin/python` 建立 Python 3.12 仿真 worker，由现有 Robo Use 主环境启动。项目的后端名为 `rlebench`，任务目录为 `tasks/rle-bench/`。本计划只用搭塔和密封盒重心判断两题验收，各运行一次本地 oracle。[套件说明](../../suites/rle-bench.md) · [解释器选择逻辑](../../../src/robouse/config.py#L275)

**本机状态（2026-11-30）**　仓库提交为 `a6b8e921`，主环境是 editable 安装的 Robo Use 0.6.1、Python 3.12.16、MuJoCo 3.3.0。RLE-Bench 专用 worker 已安装。按 RoboHub 的 `runtimes/rlebench` 配方取以下版本，源码、依赖锁和启动配置放在 `/root/.cache/robouse/rlebench/`。[项目运行时](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/runtimes/rlebench/Dockerfile) · [RLE-Bench 作者的提交清单](https://github.com/RLE-Bench/RLE-Bench/blob/34a73aa3daebd92a4adc56142b87f2bccda4780d/sim/robocasa/pins.env)

| 组件 | 本计划使用的版本 | 来源 |
|---|---|---|
| robosuite | 1.5.2，`5ce6643f3092639d08f7b0f90ed1c6a84f50552c` | 现有 `robosuite-src` 含该提交，从本地 Git 对象取一份独立 checkout |
| RoboCasa | 1.0.1，`b4684e6ee37d377cc392e98302a6b916d588b415` | 从作者仓库获取。本机厨房后端也是 1.0.1，但位于另一提交 `456174f` |
| worker 依赖 | 25 项，包括 MuJoCo 3.3.1、NumPy 2.2.5、SciPy 1.15.3、Numba 0.61.2、Gymnasium 0.29.1 | RoboHub 专用依赖锁 |
| Family 03 场景 | RLE-Bench `34a73aa3daebd92a4adc56142b87f2bccda4780d` | 项目已随附场景源码。积木和密封盒由代码生成，机器人和桌面模型随 robosuite 分发 |

## 1. 准备固定源码和依赖锁

- [x] 后续命令在同一 Bash 会话依次执行。本机已有持久 CPython 3.12.13、uv、Git、CA 证书、OSMesa、libGL 和 GLib。创建独立的实验目录，用于保存本次安装清单及两次试验的产物。[场景源码来源](../../../src/robouse/backends/rlebench/rlebench_upstream/VENDORED.md) · [官方依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/runtimes/rlebench/requirements-rlebench.txt)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
BASE=/root/.local/share/uv/python/cpython-3.12.13-linux-x86_64-gnu/bin/python3.12
UV=/root/.local/bin/uv
CACHE=/root/.cache/robouse
RT=$CACHE/rlebench
VENV=$CACHE/rlebench-venv
PY=$VENV/bin/python
SUITE=$RT/src/robosuite
CASA=$RT/src/robocasa
LOCK=$RT/requirements-rlebench.txt
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
SUITE_SHA=5ce6643f3092639d08f7b0f90ed1c6a84f50552c
CASA_SHA=b4684e6ee37d377cc392e98302a6b916d588b415
cd "$REPO"
"$MAIN/robouse" --version
"$BASE" -I -c 'import sys; assert sys.version_info[:3] == (3, 12, 13)'
mkdir -p "$RT/src" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/rlebench-install-check.XXXXXXXX")
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/runtimes/rlebench/requirements-rlebench.txt" -o "$LOCK.part"
printf '%s  %s\n' 2d583260018ce98b8b425f7edf716a204f86532074a8d5b83104796eafa8afd3 "$LOCK.part" | sha256sum -c -
mv "$LOCK.part" "$LOCK"
```

- [x] 获取两个固定 checkout，并核对提交和跟踪文件。本地 robosuite 对象可省去一次网络下载。两个目录之后均为 editable 安装的源码，须长期保留。

```bash
checkout_pin() {
    local dir=$1 source=$2 commit=$3
    if [[ ! -e "$dir" ]]; then git init -q "$dir"; fi
    test -d "$dir/.git"
    if ! git -C "$dir" rev-parse --verify HEAD >/dev/null 2>&1; then
        git -C "$dir" fetch --update-shallow --depth 1 "$source" "$commit"
        git -C "$dir" checkout -q --detach FETCH_HEAD
    fi
    test "$(git -C "$dir" rev-parse HEAD)" = "$commit"
    git -C "$dir" diff --quiet HEAD --
}
SUITE_SOURCE=https://github.com/ARISE-Initiative/robosuite.git
if git -C "$CACHE/robosuite-src" cat-file -e "$SUITE_SHA^{commit}" 2>/dev/null; then
    SUITE_SOURCE=$CACHE/robosuite-src
fi
checkout_pin "$SUITE" "$SUITE_SOURCE" "$SUITE_SHA"
checkout_pin "$CASA" https://github.com/robocasa/robocasa.git "$CASA_SHA"
```

## 2. 建立 worker 并验证离屏运行环境

- [x] 先安装专用锁，再以 editable 方式安装两份源码。两条命令按镜像使用 `--no-deps`，使 worker 的包版本与配方一致。保存仅供本套件启动会话加载的 `runtime.env`。OSMesa 提供 CPU 离屏渲染，该路径按作者要求关闭 Numba JIT。[上游渲染配置](https://github.com/RLE-Bench/RLE-Bench/blob/34a73aa3daebd92a4adc56142b87f2bccda4780d/sim/robocasa/base/Dockerfile)

```bash
if [[ ! -e "$VENV" ]]; then "$UV" venv --python "$BASE" "$VENV"; fi
"$PY" -I -c 'import sys; assert sys.prefix == sys.argv[1] and sys.version_info[:2] == (3, 12)' "$VENV"
"$UV" pip install --python "$PY" --no-deps -r "$LOCK"
"$UV" pip install --python "$PY" --no-deps -e "$SUITE" -e "$CASA"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
cat > "$RT/runtime.env" <<EOF
export PATH="$MAIN:\$PATH"
export ROBOUSE_RLEBENCH_PYTHON="$PY"
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa NUMBA_DISABLE_JIT=1
EOF
source "$RT/runtime.env"
"$MAIN/python" -I -c 'from robouse import config; import sys; assert str(config.sim_python("rlebench")) == sys.argv[1]' "$PY"
```

- [x] 核对锁中每个包、两份源码的实际加载位置，以及 Panda、Omron 底座和桌面的资源文件。在无显示器条件下创建并释放一个 MuJoCo 图形上下文。两题的场景渲染在下一节实际验收。以后在新 shell 中运行该后端时，先执行 `source /root/.cache/robouse/rlebench/runtime.env`。

```bash
env -u DISPLAY "$PY" -I - "$LOCK" "$SUITE" "$CASA" <<'PY'
import sys
from importlib.metadata import version
from importlib.util import find_spec
from pathlib import Path
import mujoco, numba, robosuite

lock, suite, casa = map(Path, sys.argv[1:])
pins = [line.split("==") for line in lock.read_text().splitlines() if line and not line.startswith("#")]
assert len(pins) == 25
for package, expected in pins:
    assert version(package) == expected, (package, version(package), expected)
assert version("robosuite") == "1.5.2" and Path(robosuite.__file__).resolve() == suite / "robosuite/__init__.py"
assert version("robocasa") == "1.0.1" and Path(find_spec("robocasa").origin).resolve() == casa / "robocasa/__init__.py"
for rel in ("models/assets/robots/panda/robot.xml", "models/assets/bases/omron_mobile_base.xml",
            "models/assets/arenas/table_arena.xml", "controllers/config/robots/default_panda.json",
            "controllers/config/robots/default_pandaomron.json"):
    assert (suite / "robosuite" / rel).is_file(), rel
assert numba.config.DISABLE_JIT == 1
ctx = mujoco.GLContext(64, 64)
ctx.make_current()
ctx.free()
print("25 pins, source paths, robot assets and OSMesa OK")
PY
```

## 3. 只验收两个 oracle 任务

| 任务 | 覆盖内容 | worker 固定场景种子 | 控制步数上限 |
|---|---|---:|---:|
| [rle-tower-max-height](../../../tasks/rle-bench/rle-tower-max-height/task.md) | PandaOmron 移动机械臂使用 12 维控制搭塔，按稳定后的塔高评分 | 1084389145 | 50000 |
| [rle-hidden-com-box-1](../../../tasks/rle-bench/rle-hidden-com-box-1/task.md) | 固定 Panda 使用 7 维控制提箱，根据顶视 RGB 图判断并提交配重所在象限 | 7007（第 1 箱） | 12000 |

- [x] 由主环境启动两题的本地 oracle，串行各一次，零重试。两份任务文件的 episode 种子均为 `0`，命令沿用这个默认值。worker 按项目任务表另行取上表的场景种子，并由后端设置 `PYTHONHASHSEED=0`。保留 worker 标准错误输出，便于在相应 trial 的 `episode/server.log` 排查模型、控制器或离屏渲染故障。[worker 启动](../../../src/robouse/backends/rlebench/backend.py#L130) · [场景种子选择](../../../src/robouse/backends/rlebench/backend.py#L188)

```bash
export ROBOUSE_RLEBENCH_QUIET=0
env -u DISPLAY "$MAIN/robouse" run-many --tasks "$REPO/tasks/rle-bench" --harness oracle \
    --include rle-tower-max-height --include rle-hidden-com-box-1 \
    --epochs 1 --concurrency 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** 两个 oracle 均正常发出 `done`，在预算内取得 `reward=1`，且无异常。搭塔核对最终质量达到项目阈值 0.5。密封盒核对已提交有效象限且判定正确。分别解码本次 trial 的一帧录像。搭塔录像取移动底座左相机，密封盒录像取 `workspace` 相机，oracle 判读使用的是 `top` 相机。[两种结算规则](../../../src/robouse/backends/rlebench/backend.py#L283) · [密封盒参考解法](../../../src/robouse/backends/rlebench/oracles.py#L87)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path
import imageio.v2 as imageio
import numpy as np

out = Path(sys.argv[1])
limits = {"rle-tower-max-height": 50000, "rle-hidden-com-box-1": 12000}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == set(limits), rows
for row in rows:
    task = row["task"]
    trial = out / row["trial"]
    result = json.loads((trial / "result.json").read_text())
    episode = trial / "episode"
    ep = json.loads((episode / "result.json").read_text())
    assert row["reward"] == 1 and row["outcome"] == "done" and row["exception"] is None, row
    assert result["status"] == "completed" and result["verifier_result"]["rewards"]["reward"] == 1, task
    assert ep["task"] == task and ep["seed"] == 0 and ep["success_mode"] == "final", ep
    assert ep["outcome"] == "done" and ep["success"] is True, ep
    assert 0 < row["steps"] == ep["steps_used"] <= ep["max_steps"] == limits[task], ep
    detail = ep["judge_detail"]
    if task == "rle-tower-max-height":
        assert detail["pass_quality"] == 0.5 and 0.5 <= detail["quality"] <= 1, detail
    else:
        assert detail["submitted"] in {"A", "B", "C", "D"} and detail["correct"] is True, detail
    with imageio.get_reader(str(episode / "recording.mp4"), format="FFMPEG") as video:
        frame = video.get_data(0)
    assert frame.ndim == 3 and frame.shape[2] == 3 and np.any(frame != frame[0, 0]), task
    print(task, row["steps"], detail, frame.shape)
PY
```

**制订时已验证**　官方依赖锁摘要匹配，25 个包均有适用于本机 CPython 3.12 / Linux x86_64 的 wheel。项目随附的 7 个场景模块与上游固定提交逐字节一致。主环境 `run-many --dry-run` 精确列出上述两题，共 2 个 trial、并发 1、重试 0。

## 本机安装验收（2026-11-30）

两题的 episode 种子均为 0。`rle-tower-max-height` 使用 2070/50000 步，最终质量 0.569179，超过阈值 0.5。`rle-hidden-com-box-1` 使用 240/12000 步，提交的象限判定正确。两题均以 `done` 结束，`reward=1`、无异常，两段录像均可解码出 512 × 512 的非单色 RGB 首帧。[Oracle 逐题日志](../../../runs/rlebench-install-check.3sA9X4ZD/oracle/run_log.jsonl) · [安装清单](../../../runs/rlebench-install-check.3sA9X4ZD/installed.txt)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/rle-bench` 的 **6/6 题**，**6/6 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。6 题均以 `done` 结束。[全套运行日志](../../../runs/robouse-rle-bench-6-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-rle-bench-6-codex/rle-hidden-com-box-1__codex__840271/result.json)
