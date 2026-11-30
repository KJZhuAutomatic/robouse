# MyoSuite 后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/myosuite-venv/bin/python`。** 目标环境已安装，主程序解析到上述路径。项目要求使用独立 Python 3.11 环境安装 `myosuite==2.12.2` 和 `scipy==1.16.2`。本计划采用作者在 RoboHub 镜像中使用的 CPython 3.11.16 和完整依赖锁，其中 MuJoCo 为 3.6.0、Gymnasium 为 1.2.3。主程序仍由现有 Robo Use 0.6.1 环境运行。[项目安装说明](../../suites/myosuite.md#setup) · [解释器选择逻辑](../../../src/robouse/backends/myosuite/backend.py#L140) · [官方镜像配方](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/myosuite/Dockerfile)

## 1. 准备持久的 Python 3.11

- [x] 在同一个 Bash 会话中执行各节。本机现有的 `/root/.local/bin/python3.11` 实际指向 `/tmp` 中的 3.11.15，直接用它创建 venv 会依赖该临时目录。本机 uv 0.12.1 可通过官方 0.12.5 下载清单找到 3.11.16。使用 `--no-bin` 将解释器安装到 uv 的持久目录，同时保留已有命令入口。[uv 官方下载清单](https://github.com/astral-sh/uv/blob/0.12.5/crates/uv-python/download-metadata.json)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
PYS=/root/.local/share/uv/python
BASE=$PYS/cpython-3.11.16-linux-x86_64-gnu/bin/python3.11
VENV=/root/.cache/robouse/myosuite-venv
PY=$VENV/bin/python
cd "$REPO"
export PATH="$MAIN:$PATH"
"$MAIN/python" -c 'import sys; from robouse import config; p = config.sim_python("myosuite"); print(p); assert str(p) == sys.argv[1]' "$PY"
"$UV" python install --no-bin --install-dir "$PYS" \
    --python-downloads-json-url https://raw.githubusercontent.com/astral-sh/uv/0.12.5/crates/uv-python/download-metadata.json 3.11.16
"$BASE" -c 'import sys; assert sys.version_info[:3] == (3, 11, 16)'
test ! -e "$VENV"
"$UV" venv --python "$BASE" "$VENV"
```

若执行中断且 venv 已创建，先用 `"$PY" -c 'import sys; print(sys.version, sys.prefix, sys.base_prefix)'` 核实目标路径、版本和持久安装位置，再从依赖安装步骤继续。

## 2. 校验发行包和依赖锁，配置离屏渲染

- [x] 官方锁固定 26 项依赖，MyoSuite wheel 单独校验后一起安装。wheel 约 91 MB，内含本次使用的 MyoSim 模型和网格。手部任务的策略权重已随仓库提供，oracle 用 NumPy 执行。[固定依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/myosuite/requirements-myosuite.txt) · [官方发行包](https://pypi.org/project/MyoSuite/2.12.2/#files) · [策略文件](../../../tasks/myosuite/myosuite-hand-key-turn/oracle/policy.json)

```bash
ART=/root/.cache/robouse/myosuite
mkdir -p "$ART"
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$ART/requirements-myosuite.txt
WHEEL=$ART/myosuite-2.12.2-py3-none-any.whl
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/myosuite/requirements-myosuite.txt" -o "$LOCK"
printf '%s  %s\n' 9cfcfc558a84188170667942873e44cdbc231d07b9bb373dc742935320883927 "$LOCK" | sha256sum -c -
"$MAIN/python" -m pip download --no-deps --only-binary=:all: --python-version 3.11 \
    --dest "$ART" myosuite==2.12.2
printf '%s  %s\n' bec0133d9d4ba0249aeccdd7de632eead4749436ffb4e5a3c44a8f9cedafd9ea "$WHEEL" | sha256sum -c -
"$UV" pip install --python "$PY" "$WHEEL" -r "$LOCK"
"$UV" pip freeze --python "$PY" > "$ART/installed.txt"
```

- [x] 本机已有 OSMesa，验收会话显式使用官方镜像的 OSMesa 配置。若直接启动 Linux worker 且未指定渲染方式，worker 自身默认选择 EGL。以下命令核对实际解释器、包版本、模型文件和两项任务的注册信息。[worker 初始化](../../../src/robouse/backends/myosuite/worker.py#L28)

```bash
export ROBOUSE_MYOSUITE_PYTHON="$PY" ROBOUSE_MYOSUITE_QUIET=0
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa GIT_PYTHON_REFRESH=quiet
"$PY" - "$VENV" <<'PY'
import sys
from importlib.metadata import distribution, version
from pathlib import Path
import myosuite
from myosuite.utils import gym

assert Path(sys.prefix) == Path(sys.argv[1]) and sys.version_info[:3] == (3, 11, 16)
for name, pin in {"myosuite": "2.12.2", "scipy": "1.16.2", "mujoco": "3.6.0", "gymnasium": "1.2.3"}.items():
    assert version(name) == pin, name
models = Path(distribution("myosuite").locate_file("myosuite/simhive/myo_sim"))
for model in ("elbow/myoelbow_1dof6muscles.xml", "hand/myohand.xml"):
    assert (models / model).is_file(), model
for env_id in ("myoElbowPose1D6MRandom-v0", "myoHandKeyTurnFixed-v0"):
    assert gym.spec(env_id).id == env_id
PY
```

## 3. 两个任务各运行一次 oracle

两个任务取自项目探测清单，分别验证肌肉控制器与策略权重。保留任务自带种子；worker 将种子传给环境构造函数。两题均在 `robo done` 后保持最后一组肌肉激励 10 步，再读取 MyoSuite 的 `solved` 判定。[探测清单](../../../task-lists/myosuite-probe.txt) · [任务判分](../../suites/myosuite.md#success)

| 任务 | 种子与预算 | 通过条件 |
|---|---|---|
| `myosuite-elbow-pose` | seed 8，300 步 | 用 6 条肌肉将肘关节移至目标，最终角度误差小于 0.175 rad。覆盖关节控制和 SciPy 有界最小二乘求解。[任务定义](../../../tasks/myosuite/myosuite-elbow-pose/task.md#L39) |
| `myosuite-hand-key-turn` | seed 0，500 步 | 用随仓库提供的 NPG 策略控制 39 条肌肉，最终钥匙转角大于 3.14 rad。覆盖逐步肌肉激励和手部接触。[任务定义](../../../tasks/myosuite/myosuite-hand-key-turn/task.md#L39) |

- [x] 从主环境发起两个独立 trial，串行执行，各一次。输出写入本次新目录。

```bash
mkdir -p "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/myosuite-install-check.XXXXXXXX")
"$MAIN/robouse" run-many --tasks "$REPO/tasks/myosuite" --harness oracle \
    --include myosuite-elbow-pose --include myosuite-hand-key-turn \
    --concurrency 1 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2**。`run_log.jsonl` 应恰好包含这两项，两项均为 `reward=1`、`outcome=done`、`exception=null`，且有预算内的实际步数。下面的命令同时展示每题的最终物理指标，便于复核。[后端最终判分逻辑](../../../src/robouse/backends/myosuite/backend.py#L338)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path

out = Path(sys.argv[1])
budgets = {"myosuite-elbow-pose": 300, "myosuite-hand-key-turn": 500}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {row["task"] for row in rows} == set(budgets), rows
for row in rows:
    assert row["reward"] == 1 and row["outcome"] == "done" and row["exception"] is None, row
    assert 0 < row["steps"] <= budgets[row["task"]], row
    episode = json.loads((out / row["trial"] / "result.json").read_text())["episode"]
    assert episode["success"] is True and episode["judge_detail"]["success"] is True
    print(row["task"], row["steps"], episode["judge_detail"]["detail"])
PY
```

若 worker 启动失败，先用 `test -x "$PY"` 和 `"$PY" -V` 检查目标 venv 及其基础 Python，再查对应 trial 的 `episode/server.log`。若任务正常结束但得分为零，用 `result.json` 中的 `episode.judge_detail` 区分肘关节角度误差与钥匙转角不足。

## 本机安装验收（2026-11-30）

安装执行者已确认 `myosuite-elbow-pose` 和 `myosuite-hand-key-turn` 两题的 oracle 验收通过。Python 3.11.16 worker 的 26 项锁定依赖已逐项复核，缓存保留 `/root/.cache/robouse/myosuite/installed.txt`。独立验收目录已清理，两次 oracle 的步数无留存日志可复核。

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/myosuite` 的 **15/15 题**，**14/15 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。14 题以 `done` 结束并得分。`myosuite-hand-key-turn` 用满 500 步，以 `budget_exhausted` 结束，得分为 0。[全套运行日志](../../../runs/robouse-myosuite-15-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-myosuite-15-codex/myosuite-finger-pose-fixed__codex__0ef5cf/result.json)
