# HumanoidBench 后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/humanoidbench-venv/bin/python`。** 本机现有的 Robo Use 主程序使用 Python 3.12，启动独立的 Python 3.11 模拟器进程（worker），在 CPU 上运行 MuJoCo 和 Unitree H1 行走策略。项目套件总表指向 Hub 镜像，HumanoidBench 专页也给出了本地安装步骤和本地 oracle 验证记录。本计划采用专页的本地目录及官方镜像的依赖锁与 OSMesa 配置。[本地安装说明](../../suites/humanoidbench.md#setup) · [项目验证记录](../../suites/humanoidbench.md#validation) · [官方镜像配方](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/humanoidbench/Dockerfile)

| 本地位置 | 用途 |
|---|---|
| `/root/.cache/robouse/src/humanoid-bench` | 上游源码、H1 与 Shadow Hand 模型、MuJoCo 场景。editable 安装后保留此目录 |
| `/root/.cache/robouse/humanoidbench-venv` | Python 3.11.16 和 worker 专用依赖 |
| `/root/.cache/robouse/humanoidbench/` | 步态权重 `h1_motion.pt` 和随附的 `unitree_rl_gym_LICENSE` |

## 1. 准备固定源码和解释器

- [x] 各节在同一个 Bash 会话中执行。安装时本机已有持久 CPython 3.11.16、uv 0.12.1、Git、CA 证书及系统库 `libosmesa6`、`libgl1`、`libglib2.0-0`。从固定提交浅取源码，并核对本次运行使用的解释器与权重路径。[后端配置入口](../../../src/robouse/backends/humanoidbench/backend.py#L70)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.11.16-linux-x86_64-gnu/bin/python3.11
CACHE=/root/.cache/robouse
SRC=$CACHE/src/humanoid-bench
VENV=$CACHE/humanoidbench-venv
PY=$VENV/bin/python
POLICY=$CACHE/humanoidbench/h1_motion.pt
PIN=cb1189039151c8aadaaa987b442da54383c87fab
cd "$REPO"
export PATH="$MAIN:$PATH"
export ROBOUSE_HUMANOIDBENCH_PYTHON="$PY" ROBOUSE_HUMANOIDBENCH_POLICY="$POLICY"
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
"$MAIN/python" -I - "$PY" "$POLICY" <<'PY'
import sys
from robouse import config
import robouse.backends.humanoidbench

assert str(config.sim_python("humanoidbench")) == sys.argv[1]
assert str(config.path("ROBOUSE_HUMANOIDBENCH_POLICY", config.cache_dir() / "humanoidbench/h1_motion.pt")) == sys.argv[2]
PY
mkdir -p "$CACHE/src" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/humanoidbench-install-check.XXXXXXXX")
if [[ ! -e "$SRC" ]]; then git init -q "$SRC"; fi
test -d "$SRC/.git"
if ! git -C "$SRC" rev-parse --verify HEAD >/dev/null 2>&1; then
    git -C "$SRC" fetch --depth 1 https://github.com/carlosferrazza/humanoid-bench.git "$PIN"
    git -C "$SRC" checkout --detach FETCH_HEAD
fi
test "$(git -C "$SRC" rev-parse HEAD)" = "$PIN"
git -C "$SRC" diff --quiet HEAD --
if [[ ! -e "$VENV" ]]; then "$UV" venv --python "$BASE" "$VENV"; fi
"$PY" -I -c 'import sys; assert sys.prefix == sys.argv[1] and sys.version_info[:3] == (3, 11, 16)' "$VENV"
```

## 2. 安装运行依赖，校验步态权重和许可证

- [x] 先安装作者固定的 31 项运行依赖，包括 MuJoCo 3.1.6、Gymnasium 0.29.1、dm-control 1.0.20 和 NumPy 1.26.4，再用 `--no-deps -e` 安装上游包。上游 `setup.py` 同时声明了训练用的 PyTorch、Brax、Gymnax 和 MJX。项目 worker 为可选导入提供占位模块，并用 NumPy 读取和运行 TorchScript 步态权重。第 3 节按运行时锁逐项验版本，避免把 editable 包的训练依赖计入验收。[官方依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/humanoidbench/requirements-humanoidbench.txt) · [上游包声明](https://github.com/carlosferrazza/humanoid-bench/blob/cb1189039151c8aadaaa987b442da54383c87fab/setup.py) · [worker 策略加载代码](../../../src/robouse/backends/humanoidbench/worker.py#L34)

```bash
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$CHECK/requirements-humanoidbench.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/humanoidbench/requirements-humanoidbench.txt" -o "$LOCK"
printf '%s  %s\n' dc58ee67806664a6a8d5e86f7e454e68fd8267107d5cd844858e1f8c8232954b "$LOCK" | sha256sum -c -
"$UV" pip install --python "$PY" -r "$LOCK"
"$UV" pip install --python "$PY" --no-deps -e "$SRC"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
```

- [x] 按项目清单下载 Unitree 提交 `276801e46c5d433564f24658bac64f254b7d2d4b` 中的两个文件。项目下载函数会逐个验证 SHA-256，再把文件移入目标位置。步态权重的摘要应为 `44a0fbceb81f3877833ae9a398d039bea1759cb0d3c8188181013885f70589eb`。[权重与许可证清单](../../../assets/humanoidbench/provenance.json) · [项目下载函数](../../../src/robouse/lib/download.py#L22)

```bash
"$MAIN/python" -I - "$REPO/assets/humanoidbench/provenance.json" "$(dirname "$POLICY")" <<'PY'
import json, sys
from pathlib import Path
from robouse.lib.download import fetch

manifest = json.loads(Path(sys.argv[1]).read_text())
for entry in manifest["files"]:
    dest = Path(sys.argv[2]) / entry["path"]
    fetch(entry["url"], dest, entry["sha256"])
    print(dest, entry["sha256"])
PY
```

## 3. 启动任务前核对 worker

- [x] 从 worker 解释器核对依赖、两题的 Gymnasium 注册名和场景 XML。按 worker 自己的加载逻辑读取权重，做一次 NumPy 前向计算，并创建 OSMesa 上下文。此步不启动任务。[worker 初始化](../../../src/robouse/backends/humanoidbench/worker.py#L220)

```bash
WORKER=$REPO/src/robouse/backends/humanoidbench/worker.py
"$PY" -I - "$LOCK" "$SRC" "$WORKER" "$POLICY" <<'PY'
import runpy, sys
from importlib.metadata import version
from pathlib import Path
import gymnasium as gym
import mujoco
import numpy as np

lock, src, worker, policy = map(Path, sys.argv[1:])
for line in lock.read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        name, pin = line.split("==")
        assert version(name) == pin, name
runtime = runpy.run_path(str(worker))
runtime["_stub_modules"]()
import humanoid_bench

pkg = Path(humanoid_bench.__file__).resolve().parent
assert pkg == src / "humanoid_bench"
for task, budget in (("walk", 1000), ("push", 500)):
    assert gym.spec(f"h1hand-{task}-v0").max_episode_steps == budget
    assert (pkg / "assets/envs" / f"h1hand_pos_{task}.xml").is_file()
actor = runtime["H1WalkPolicy"](str(policy))
targets = actor([1, 0, 0, 0], np.zeros(3), actor.DEFAULT, np.zeros(10), np.zeros(3))
assert targets.shape == (10,) and np.isfinite(targets).all()
ctx = mujoco.GLContext(64, 64)
ctx.make_current()
ctx.free()
PY
```

## 4. 两个任务各运行一次 oracle

两题分别覆盖 H1 行走策略的累计回报判分，以及双手逆运动学、箱体接触和目标判定。运行器沿用各自 `task.md` 的种子。推箱目标随种子改变，项目验证过的布局使用 12。[两类判分的实现](../../../src/robouse/backends/humanoidbench/worker.py#L433)

| 任务 | 固定种子 | 通过条件 |
|---|---:|---|
| [humanoidbench-walk](../../../tasks/humanoidbench/humanoidbench-walk/task.md) | 0 | 1000 步内累计回报达到 700，`success_rule=return` |
| [humanoidbench-push](../../../tasks/humanoidbench/humanoidbench-push/task.md) | 12 | 500 步内箱子中心与目标的三维距离严格小于 5 cm，触发上游 `info["success"]`，`success_rule=flag` |

- [x] 用主环境串行启动两次试验，结果写入第 1 节新建的目录。保留 worker 的 stderr 以便排查。

```bash
export ROBOUSE_HUMANOIDBENCH_QUIET=0
"$MAIN/robouse" run-many --tasks "$REPO/tasks/humanoidbench" --harness oracle \
    --include humanoidbench-walk --include humanoidbench-push \
    --concurrency 1 --epochs 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** `run_log.jsonl` 中每题恰有一条记录，均为 `reward=1`、`outcome=success_reached`、`exception=null`。再从每个 trial 的 `episode/result.json` 验证种子、步数和对应的成功信号。两题都在第一次成功时结束。[后端判分](../../../src/robouse/backends/humanoidbench/backend.py#L294) · [worker 判分详情](../../../src/robouse/backends/humanoidbench/worker.py#L535)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path

out = Path(sys.argv[1])
expected = {"humanoidbench-walk": (0, 1000, "return"), "humanoidbench-push": (12, 500, "flag")}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == set(expected), rows
for r in rows:
    seed, budget, rule = expected[r["task"]]
    assert r["reward"] == 1 and r["outcome"] == "success_reached" and r["exception"] is None, r
    ep = json.loads((out / r["trial"] / "episode/result.json").read_text())
    detail = ep["judge_detail"]
    assert ep["task"] == r["task"] and ep["seed"] == seed and ep["success"] is True, ep
    assert 0 < r["steps"] == detail["success_step"] <= budget, r
    assert detail["success"] is True and detail["success_rule"] == rule, detail
    if rule == "return":
        assert detail["return"] >= detail["success_bar"] == 700, detail
    else:
        assert detail["last_info"]["success"] == 1, detail
    print(r["task"], seed, rule, r["steps"])
PY
```

若进程启动失败，查看对应 trial 的 `episode/server.log`，依次核对解释器、权重路径和 OSMesa。若推箱得零分，先从结果核对 seed 12 及 `last_info.target_dist`。项目记录的成功步数会因平台而略有差异，验收以任务自身的成功信号和预算为准。

**制订时已核对（2026-11-30）**　本机 uv 已按 CPython 3.11.16 解析全部 31 项依赖，权重与许可证的实际 SHA-256 均与清单一致。`run-many --dry-run` 只列出上述两题，各一次、并发 1、重试 0。

## 本机验收记录（2026-11-30）

worker 使用计划指定的 CPython 3.11.16 和上游提交 `cb1189039151c8aadaaa987b442da54383c87fab`。31 项运行依赖版本与锁文件逐项一致。锁文件、权重和许可证的 SHA-256 校验通过。两题的环境注册和场景 XML、步态策略 NumPy 前向计算、OSMesa 上下文创建均通过预检。[安装清单](../../../runs/humanoidbench-install-check.MBm7j0Xc/installed.txt)

| 任务 | 种子 | 成功步数 / 预算 | 实测成功信号 |
|---|---:|---:|---|
| [humanoidbench-walk](../../../runs/humanoidbench-install-check.MBm7j0Xc/oracle/humanoidbench-walk__oracle__250cd0/episode/result.json) | 0 | 759 / 1000 | 累计回报 700.94，达到门槛 700 |
| [humanoidbench-push](../../../runs/humanoidbench-install-check.MBm7j0Xc/oracle/humanoidbench-push__oracle__214dd1/episode/result.json) | 12 | 199 / 500 | 箱子距目标 4.89 cm，小于 5 cm，上游 `success=1` |

两项 oracle 均首次运行通过，各有一条记录，均为 `reward=1`、`outcome=success_reached`、`exception=null`。[验收日志](../../../runs/humanoidbench-install-check.MBm7j0Xc/oracle/run_log.jsonl)

推箱结果同时记有一条 `fall` 事件。上游推箱任务在箱子距目标小于 5 cm 时设置终止标志，后端会将该标志记为 `fall`。本次运行在同一步触发上游成功判定。[后端事件记录](../../../src/robouse/backends/humanoidbench/backend.py#L266)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/humanoidbench` 的 **7/7 题**，**6/7 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。6 题达到 `success_reached`。`humanoidbench-pole` 用满 1000 步，以 `budget_exhausted` 结束，得分为 0。[全套运行日志](../../../runs/robouse-humanoidbench-7-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-humanoidbench-7-codex/humanoidbench-reach__codex__309021/result.json)
