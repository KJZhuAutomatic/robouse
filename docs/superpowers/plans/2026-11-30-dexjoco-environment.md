# DexJoCo 后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/dexjoco-venv/bin/python`，固定源码目录为 `/root/.cache/robouse/dexjoco`。** 项目通过独立 worker 加载 MuJoCo 场景和网格，两者均从源码树读取，因此 editable 安装后仍需保留该目录。本机已按计划创建这两个目录。已有持久 CPython 3.11.16、uv、Git、编译工具和 OSMesa；主环境 Robo Use 0.6.1 已有 `robouse[dexjoco]` 需要的 MuJoCo 3.3.0、SciPy 和录像依赖。[项目安装说明](../../suites/dexjoco.md#setup) · [主环境 extra](../../../pyproject.toml#L58) · [worker 路径选择](../../../src/robouse/backends/dexjoco/backend.py#L94)

## 1. 准备上游源码和专用 venv

- [x] 在同一个 Bash 会话执行各节。先确认主程序使用的 worker 路径及 oracle 的 SciPy 导入，再浅取作者指定的完整提交（约 305 MB）。本机 `PATH` 中也有指向 `/tmp` 的 Python 3.11，下面直接使用持久解释器。

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.11.16-linux-x86_64-gnu/bin/python3.11
SRC=/root/.cache/robouse/dexjoco
VENV=/root/.cache/robouse/dexjoco-venv
PY=$VENV/bin/python
PIN=8d23b0fab23b17a58c4b55f3942e17013aaf8267
cd "$REPO"
export PATH="$MAIN:$PATH"
"$MAIN/python" -c 'import sys; from robouse import config; from scipy.spatial.transform import Rotation; assert str(config.sim_python("dexjoco")) == sys.argv[1]' "$PY"
"$BASE" -c 'import sys; assert sys.version_info[:3] == (3, 11, 16)'
if [[ ! -e "$SRC" ]]; then git init -q "$SRC"; fi
test -d "$SRC/.git"
if ! git -C "$SRC" rev-parse --verify HEAD >/dev/null 2>&1; then
    git -C "$SRC" fetch --depth 1 https://github.com/brave-eai/dexjoco.git "$PIN"
    git -C "$SRC" checkout --detach FETCH_HEAD
fi
test "$(git -C "$SRC" rev-parse HEAD)" = "$PIN"
git -C "$SRC" diff --quiet HEAD --
test ! -e "$VENV"
"$UV" venv --python "$BASE" "$VENV"
```

如中断后重试，先核对源码 HEAD、`"$PY" -V` 和 venv 的 `pyvenv.cfg`。已按本计划创建的环境可直接继续第 2 节。

## 2. 安装依赖并核对场景

- [x] 以 RoboHub 的 35 项 worker 依赖锁为基准，保存原件并校验 SHA-256。本地安装保留 MuJoCo 3.4.0、NumPy 1.26.4、Gymnasium 1.0.0、Zarr 2.18.6 和 numcodecs 0.15.1。项目指定 `numcodecs<0.16`，因为 Zarr 2 使用的函数在新版中已移除。[镜像安装顺序](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/dexjoco/Dockerfile) · [原始依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/dexjoco/requirements-dexjoco.txt)

**本地版本调整仅一项。** 镜像锁中的 PyAV 18.1.0 已因音频解码缺陷被发布方撤回。DexJoCo 对 `av` 没有固定版本，本计划在锁文件副本中采用维护者指定的修复版 18.1.1。先正常安装依赖（允许构建仅发布源码包的 `asciitree==0.3.3`），再从含 `pyproject.toml` 的 `$SRC/dexjoco` 子目录安装 DexJoCo 本身。[上游依赖声明](https://github.com/brave-eai/dexjoco/blob/8d23b0fab23b17a58c4b55f3942e17013aaf8267/dexjoco/pyproject.toml) · [PyAV 撤回说明](https://pypi.org/project/av/18.1.0/)

```bash
mkdir -p "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/dexjoco-install-check.XXXXXXXX")
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$CHECK/requirements-dexjoco.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/dexjoco/requirements-dexjoco.txt" -o "$LOCK"
printf '%s  %s\n' 12d6ff98d1d69eff418f9386154f4d5c5355a84d0925f1f18156c1fa50afd356 "$LOCK" | sha256sum -c -
sed 's/^av==18\.1\.0$/av==18.1.1/' "$LOCK" > "$CHECK/requirements-local.txt"
"$UV" pip install --python "$PY" -r "$CHECK/requirements-local.txt"
"$UV" pip install --python "$PY" --no-deps -e "$SRC/dexjoco"
"$UV" pip check --python "$PY"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
```

- [x] 在验收会话使用 OSMesa 和单线程 BLAS，核对实际载入的包位置、两项任务的注册名及场景 XML。两题所需的初始状态和演示轨迹分别随 `task.md` 和 `oracle/demo.json` 提供。只有重新生成任务时才需要下载原始演示数据。[worker 的场景初始化](../../../src/robouse/backends/dexjoco/worker.py#L132) · [演示回放逻辑](../../../src/robouse/backends/dexjoco/backend.py#L159)

```bash
export ROBOUSE_DEXJOCO_PYTHON="$PY" ROBOUSE_DEXJOCO_QUIET=0
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
"$PY" - "$SRC" "$VENV" <<'PY'
import sys
from importlib.metadata import version
from pathlib import Path
import dexjoco, zarr
from dexjoco.tasks.mappings import CONFIG_MAPPING

pkg = Path(dexjoco.__file__).resolve().parent
assert pkg == Path(sys.argv[1]) / "dexjoco/dexjoco"
assert Path(sys.prefix) == Path(sys.argv[2]) and sys.version_info[:2] == (3, 11)
pins = {"mujoco": "3.4.0", "numpy": "1.26.4", "gymnasium": "1.0.0",
        "zarr": "2.18.6", "numcodecs": "0.15.1", "av": "18.1.1"}
for name, pin in pins.items():
    assert version(name) == pin, name
for task, scene in (("water_plant", "arena_arm_hand_plant.xml"),
                    ("bimanual_assembly", "arena_arm_hand_bimanual_assembly.xml")):
    assert task in CONFIG_MAPPING and (pkg / "sim/envs/xmls" / scene).is_file(), task
PY
```

## 3. 两个任务各运行一次 oracle

两题均从任务记录的初始状态开始，使用 seed 0。oracle 通过 `robo` 接口回放人类演示，环境首次报告成功即结束。装配任务使用仓库当前的 `2026-03-19_19-30-52` 示范，作者已在 Linux 上验证过这段回放。不同机器的物理回放可能有差异，验收按成功信号和步数预算判定。[任务来源与 Linux 验证记录](../../suites/dexjoco.md#validation)

| 任务 | 验证范围 | 通过条件 |
|---|---|---|
| `dexjoco-water-plant` | 单臂 22 维控制，预算 2500 步 | 喷嘴位于规定浇水区域，持续扣动扳机 30 步；在区域外触发会导致失败。[任务定义](../../../tasks/dexjoco/dexjoco-water-plant/task.md#L88) |
| `dexjoco-assembly` | 双臂 44 维协调与接触，预算 3000 步 | 将圆销插入孔内，连续接触孔底 30 步。[任务定义](../../../tasks/dexjoco/dexjoco-assembly/task.md#L109) |

- [x] 从主环境串行执行这两个精确的任务 ID。

```bash
"$MAIN/robouse" run-many --tasks "$REPO/tasks/dexjoco" --harness oracle \
    --include dexjoco-water-plant --include dexjoco-assembly \
    --concurrency 1 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2**。`run_log.jsonl` 恰好各有一条记录，两条均为 `reward=1`、`outcome=success_reached`、`exception=null`，且有预算内的实际仿真步数。

```bash
"$MAIN/python" - "$CHECK/oracle/run_log.jsonl" <<'PY'
import json, sys
from pathlib import Path

budgets = {"dexjoco-water-plant": 2500, "dexjoco-assembly": 3000}
rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
assert len(rows) == 2 and {row["task"] for row in rows} == set(budgets), rows
for row in rows:
    assert row["reward"] == 1 and row["outcome"] == "success_reached" and row["exception"] is None, row
    assert 0 < row["steps"] <= budgets[row["task"]], row
    print(row["task"], row["outcome"], row["steps"])
PY
```

**计划核对记录（2026-11-30）**　本机 uv 已按这份修订锁和固定提交声明的依赖完成解析，35 个锁定项之外另解析出 `pip==26.3`。`run-many --dry-run` 显示上述两题、各一次、并发 1、重试 0。实际安装和得分见下方验收记录。

若 worker 启动或渲染失败，查看对应 trial 的 `episode/server.log`，复核源码路径、Zarr/numcodecs 版本和 OSMesa。若能运行但奖励为零，核对提交、MuJoCo 版本、任务的 `init_state` 和回放文件，再查看该 trial 的轨迹及录像。

## 本机验收记录（2026-11-30）

固定提交 `8d23b0fab23b17a58c4b55f3942e17013aaf8267` 已通过 editable 安装。worker 使用 CPython 3.11.16，原始依赖锁 SHA-256 校验通过，`uv pip check` 确认 37 个已安装包兼容。包路径、六项指定版本、两项任务注册名和场景 XML 均通过断言。

| 任务 | 实际步数 / 预算 | reward | outcome | exception |
|---|---:|---:|---|---|
| `dexjoco-assembly` | 481 / 3000 | 1 | `success_reached` | `null` |
| `dexjoco-water-plant` | 306 / 2500 | 1 | `success_reached` | `null` |

两项 oracle 首次运行均通过，日志恰有两条记录。[验收日志](../../../runs/dexjoco-install-check.paBjzVkA/oracle/run_log.jsonl) · [安装清单](../../../runs/dexjoco-install-check.paBjzVkA/installed.txt)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/dexjoco` 的 **14/14 题**，**4/14 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。4 题达到 `success_reached`。10 条零分记录中，5 条为 `agent_timeout`、2 条为 `wall_time_exhausted`、2 条为 `done`、1 条为 `budget_exhausted`。[全套运行日志](../../../runs/robouse-dexjoco-14-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-dexjoco-14-codex/dexjoco-assembly__codex__dba1d1/result.json)
