# dm_control 后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/dmcontrol-venv/bin/python`。** Robo Use 使用后端名 `dmcontrol`，其 worker 导入的 Python 模块名是 `dm_control`。本机主程序已通过上述默认路径调用 worker。作者指定 Python 3.12、`dm-control==1.0.47` 和 `mujoco==3.14.0`；主程序继续使用自己的 MuJoCo 3.3.0。Control Suite 模型、Kinova Jaco 机械臂和 Duplo 积木资源随 wheel 提供。[项目安装规范](../../suites/dmcontrol.md#setup) · [后端选择解释器](../../../src/robouse/backends/dmcontrol/backend.py#L198)

**本机条件（2026-11-30）**　已核对 uv 0.12.1、可用于创建环境的 CPython 3.12.13、主环境 Robo Use 0.6.1 和 OSMesa。以下安装采用项目文档列出的 RoboHub 完整依赖锁，以便复现间接依赖。本机 CPython 3.12、Linux x86_64 对应的 27 项锁定依赖均有兼容 wheel。[固定版本依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/dmcontrol/requirements-dmcontrol.txt) · [官方构建配方](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/dmcontrol/Dockerfile)

## 1. 创建并配置独立 worker

- [x] 在同一个 Bash 会话执行各节。先核对主程序解析的解释器路径，下载并校验专用锁，再创建 venv。若安装中断，确认已有目标为本次创建的 Python 3.12 venv 后，可从 `uv pip install` 继续。

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.12-linux-x86_64-gnu/bin/python3.12
VENV=/root/.cache/robouse/dmcontrol-venv
PY=$VENV/bin/python
cd "$REPO"
export PATH="$MAIN:$PATH"
"$MAIN/python" -c 'import sys; from robouse import config; path = config.sim_python("dmcontrol"); print(path); assert str(path) == sys.argv[1]' "$PY"
mkdir -p "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/dmcontrol-install-check.XXXXXXXX")
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$CHECK/requirements-dmcontrol.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/dmcontrol/requirements-dmcontrol.txt" -o "$LOCK"
printf '%s  %s\n' 49bc8738e1a059f8277ab63b7c54c8c78301f617addad4c0c7b6462a8c130ba0 "$LOCK" | sha256sum -c -
test ! -e "$VENV"
"$UV" venv --python "$BASE" "$VENV"
"$UV" pip install --python "$PY" --only-binary=:all: -r "$LOCK"
```

- [x] 在验收会话中显式选用 worker 和 OSMesa。用目标 Python 核对版本及两条环境加载入口，再将实际依赖存入验收目录。新 shell 使用默认路径时 Robo Use 会自动找到该解释器；`ROBOUSE_DMCONTROL_PYTHON` 可覆盖该路径。[worker 的 Linux 渲染配置](../../../src/robouse/backends/dmcontrol/worker.py#L25)

```bash
export ROBOUSE_DMCONTROL_PYTHON="$PY" ROBOUSE_DMCONTROL_QUIET=0
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
"$PY" - "$VENV" <<'PY'
import sys
from importlib.metadata import version
from pathlib import Path
from dm_control import manipulation, suite
import mujoco

assert Path(sys.prefix) == Path(sys.argv[1]) and sys.version_info[:2] == (3, 12)
assert version("dm-control") == "1.0.47" and mujoco.__version__ == "3.14.0"
PY
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
```

## 2. 验收两个任务，各运行一次 oracle

两个任务均选自项目探测清单，各覆盖一条实际的 worker 加载路径。使用任务自带 seed，串行执行。[探测清单](../../../task-lists/dmcontrol-probe.txt) · [两条加载路径](../../../src/robouse/backends/dmcontrol/worker.py#L197)

| 任务 | 覆盖能力 | 判分条件 |
|---|---|---|
| `dmcontrol-reacher-hard` | Control Suite 的平面双关节力矩控制，seed 0 | 在 500 步内让指尖连续 25 步处于小目标范围内。[任务定义](../../../tasks/dmcontrol/dmcontrol-reacher-hard/task.md#L39) |
| `dmcontrol-jaco-lift-brick` | Jaco 三指抓取、末端控制和积木模型，seed 4 | 在 600 步内将砖块最低角抬到 0.300 m 或以上，连续保持 25 步。[任务定义](../../../tasks/dmcontrol/dmcontrol-jaco-lift-brick/task.md#L39) |

- [x] 用精确任务 ID 从主环境发起两个 trial。结果写入此次独立的 `$CHECK/oracle` 目录。

```bash
"$MAIN/robouse" run-many --tasks "$REPO/tasks/dmcontrol" \
    --include dmcontrol-reacher-hard --include dmcontrol-jaco-lift-brick \
    --harness oracle --concurrency 1 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2**。`run_log.jsonl` 必须恰好包含指定的两项，每项奖励为 1、结果为 `success_reached`、有实际仿真步数且无异常。`run-many` 的退出码也允许奖励为零，因此以逐题记录判定。[CLI 退出条件](../../../src/robouse/cli/run.py#L348)

```bash
"$MAIN/python" - "$CHECK/oracle/run_log.jsonl" <<'PY'
import json, sys
from pathlib import Path

budgets = {"dmcontrol-reacher-hard": 500, "dmcontrol-jaco-lift-brick": 600}
rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
assert len(rows) == 2 and {row["task"] for row in rows} == set(budgets), rows
for row in rows:
    assert row["exception"] is None and row["reward"] == 1, row
    assert row["outcome"] == "success_reached" and 0 < row["steps"] <= budgets[row["task"]], row
    print(row["task"], row["outcome"], row["steps"])
PY
```

**失败定位。** 若启动时报找不到 worker，核对 `test -x "$PY"` 及主程序解析出的路径；若在首步前报 MuJoCo 兼容错误，用目标解释器重新核对 3.14.0。若渲染失败，查看对应 trial 的 `episode/server.log` 中的 OSMesa 错误。得分为零时查看该 trial 的 `result.json` 和轨迹，区分未达到持续步数与基础设施异常。

## 本机安装验收（2026-11-30）

安装执行者已确认 `dmcontrol-reacher-hard` 和 `dmcontrol-jaco-lift-brick` 两题的 oracle 验收通过。本机 worker 为 Python 3.12.13，实查 dm-control 1.0.47、MuJoCo 3.14.0。独立验收目录已清理，两次 oracle 的步数无留存日志可复核。

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/dmcontrol` 的 **17/17 题**，**16/17 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。16 题达到 `success_reached`。`dmcontrol-cartpole-swingup` 用满 1500 步，以 `budget_exhausted` 结束，得分为 0。[全套运行日志](../../../runs/robouse-dmcontrol-17-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-dmcontrol-17-codex/dmcontrol-ball-in-cup-catch__codex__6b2f26/result.json)
