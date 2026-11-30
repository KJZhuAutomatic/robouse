# MetaDrive（driving）后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/metadrive-venv/bin/python`。** Robo Use 主程序继续使用现有 Python 3.12，通过标准输入输出启动 Python 3.11 的模拟器子进程。任务套件名是 `driving`，解释器配置项是 `ROBOUSE_METADRIVE_PYTHON`。验收从项目抽查清单中选两题，各运行一次 oracle。[项目安装说明](../../suites/driving.md#setup) · [后端启动代码](../../../src/robouse/backends/driving/backend.py#L242) · [项目抽查清单](../../../task-lists/emb-probe-driving.txt)

## 1. 创建专用环境

- [x] 以下命令在同一个 Bash 会话执行。本机已有 Robo Use 0.6.1、uv 0.12.1 和持久安装的 CPython 3.11.16。系统侧已有作者镜像使用的 `libgl1`、`libglib2.0-0`、`ca-certificates` 和 `unzip`。[作者的 Linux 运行时配方](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/driving/Dockerfile)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.11.16-linux-x86_64-gnu/bin/python3.11
CACHE=/root/.cache/robouse
VENV=$CACHE/metadrive-venv
PY=$VENV/bin/python
cd "$REPO"
export PATH="$MAIN:$PATH"
export ROBOUSE_METADRIVE_PYTHON="$PY"
"$MAIN/python" -c 'import sys, imageio_ffmpeg, robouse.backends.driving; from robouse import config; assert str(config.sim_python("metadrive")) == sys.argv[1]' "$PY"
mkdir -p "$CACHE" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/metadrive-install-check.XXXXXXXX")
if [[ ! -e "$VENV" ]]; then
    "$UV" venv --python "$BASE" "$VENV"
fi
"$PY" -I -c 'import sys; assert sys.prefix == sys.argv[1] and sys.version_info[:3] == (3, 11, 16)' "$VENV"
```

## 2. 安装作者固定的依赖，预置场景资产

- [x] 使用 RoboHub 的 53 项 worker 依赖锁。发行包名是 `metadrive-simulator==0.4.3`，导入名是 `metadrive`。锁中还固定了 Gymnasium 1.3.0、Panda3D 1.10.13、pygame 2.6.1 和 NumPy 2.4.6。`progressbar==2.5` 由 uv 从源码包构建。[固定依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/driving/requirements-metadrive.txt) · [MetaDrive 发行包](https://pypi.org/project/metadrive-simulator/0.4.3/)

```bash
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$CHECK/requirements-metadrive.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/driving/requirements-metadrive.txt" -o "$LOCK"
printf '%s  %s\n' b6d43f014e29fba985d05a72a28d09b50f347cd02a3b3f8d7441e55b4be9690c "$LOCK" | sha256sum -c -
"$UV" pip install --python "$PY" -r "$LOCK"
"$UV" pip check --python "$PY"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
```

- [x] 预取官方 `assets.zip`（下载约 128 MiB，解压约 167 MiB），按作者镜像给出的 SHA-256 校验，连同模型许可文件完整解压到 worker 的 `site-packages/metadrive/assets/`。引擎在首次启动时检查资产，预置后两题可以离线运行。[官方发布包](https://github.com/metadriverse/metadrive/releases/tag/MetaDrive-0.4.3) · [引擎资产检查](https://github.com/metadriverse/metadrive/blob/MetaDrive-0.4.3/metadrive/engine/base_engine.py#L769-L781)

```bash
DOWNLOADS=$CACHE/metadrive-downloads
mkdir -p "$DOWNLOADS"
ZIP=$DOWNLOADS/assets-0.4.3.zip
SHA=4f0da9f5143a1258131c5b55f77bdf170c0f9bce8a9f18dd41b3678df779eac9
if [[ ! -f "$ZIP" ]] || ! printf '%s  %s\n' "$SHA" "$ZIP" | sha256sum --check --status; then
    PART=$(mktemp "$DOWNLOADS/assets-0.4.3.XXXXXXXX")
    curl -fLsS --retry 3 https://github.com/metadriverse/metadrive/releases/download/MetaDrive-0.4.3/assets.zip -o "$PART"
    printf '%s  %s\n' "$SHA" "$PART" | sha256sum -c -
    mv -f "$PART" "$ZIP"
fi
PKG=$("$PY" -I -c 'import sysconfig; print(sysconfig.get_path("purelib") + "/metadrive")')
test -f "$PKG/__init__.py"
unzip -oq "$ZIP" -d "$PKG"
test "$(cat "$PKG/assets/version.txt")" = 0.4.3
```

- [x] 在无显示器设置下检查原生模块、SDL 和资产。worker 会自动为 pygame 的 `topdown` 和 `route_map` 视图设置 SDL dummy 驱动。本机可直接使用这条路径。资产检查同时核对版本和上游指定的草地纹理。[worker 渲染代码](../../../src/robouse/backends/driving/worker.py#L643) · [上游资产判定](https://github.com/metadriverse/metadrive/blob/MetaDrive-0.4.3/metadrive/engine/asset_loader.py#L93-L103)

```bash
SDL_AUDIODRIVER=dummy SDL_VIDEODRIVER=dummy PYGAME_HIDE_SUPPORT_PROMPT=1 "$PY" -I - <<'PY'
from importlib.metadata import version
import cv2, pygame
from panda3d.bullet import BulletWorld
from metadrive.envs.metadrive_env import MetaDriveEnv
from metadrive.engine.asset_loader import AssetLoader

assert version("metadrive-simulator") == "0.4.3" and version("gymnasium") == "1.3.0"
assert not AssetLoader.should_update_asset(), "请复核 assets/version.txt 和草地纹理"
pygame.display.init()
assert pygame.display.get_driver() == "dummy"
pygame.display.quit()
PY
```

## 3. 只验收两个任务

两题使用任务自带的固定地图和车流。表中列出地图种子，运行器沿用两题默认的 episode seed 0。[场景配置](../../../src/robouse/backends/driving/backend.py#L88)

| 任务 | 验证内容 | 地图、种子与步数预算 |
|---|---|---|
| [driving-broken-down-car](../../../tasks/driving/driving-broken-down-car/task.md) | 识别故障车和警示三角，在有来车的相邻车道换道绕行并停车 | `SCS`，种子 2，800 步 |
| [driving-intersection-left-turn](../../../tasks/driving/driving-intersection-left-turn/task.md) | 在无信号路口等待对向车流空隙，左转并停车 | `SXS`，种子 0，900 步 |

- [x] 由主环境启动 oracle，串行各跑一次。使用第 1 节新建的结果目录，避免混入以往试验。开启 worker 的 stderr，便于从各 trial 的 `episode/server.log` 排查启动问题。

```bash
export ROBOUSE_METADRIVE_QUIET=0
"$MAIN/robouse" run-many --tasks "$REPO/tasks/driving" --harness oracle \
    --include driving-broken-down-car --include driving-intersection-left-turn \
    --concurrency 1 --epochs 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** 每题都应在预算内以 `done` 结束、奖励为 1、无异常。调用 `robo done` 并全制动 10 步后，车辆须位于终点区域（末段道路终点前后 5 米），速度低于 2 km/h，全程事件为空。核对 `at_rest` 可直接使用判分器对原始速度的判断，日志里的 `speed_kmh` 仅保留两位小数。[worker 判分代码](../../../src/robouse/backends/driving/worker.py#L620) · [任务验证器](../../../tasks/driving/driving-broken-down-car/verifier/test.sh#L7)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path

out = Path(sys.argv[1])
budgets = {"driving-broken-down-car": 800, "driving-intersection-left-turn": 900}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == set(budgets), rows
for r in rows:
    assert r["reward"] == 1 and r["outcome"] == "done" and r["exception"] is None, r
    assert 0 < r["steps"] <= budgets[r["task"]], r
    episode = json.loads((out / r["trial"] / "episode/result.json").read_text())
    detail = episode["judge_detail"]
    assert episode["task"] == r["task"] and episode["success"] is True, episode
    assert detail["in_destination_zone"] and detail["at_rest"] and detail["events"] == [], detail
    print(r["task"], r["steps"], detail["speed_kmh"], "km/h")
PY
```

**制订时已核对（2026-11-30）**　本机 uv 已按 CPython 3.11.16 解析全部 53 项依赖。项目 CLI 的 `--dry-run` 只列出上述两题，各一次、并发 1、重试 0。

**执行记录（2026-11-30）**　已创建计划指定的 CPython 3.11.16 环境。实际安装清单与锁文件的 53 项依赖逐项一致，`uv pip check` 通过。官方资产包 SHA-256、资产版本、原生模块导入及 SDL dummy 驱动检查均通过。

两题串行各运行一次，均以 `done` 结束，奖励为 1，无异常。判分器确认两车均在终点区域停稳，全程事件列表为空。下表取自安装时的验收记录。原目录 `runs/metadrive-install-check.WBOqMCFH/` 已清理。

| 任务 | 实际步数 / 预算 | 最终速度 |
|---|---:|---:|
| driving-broken-down-car | 300 / 800 | 0.68 km/h |
| driving-intersection-left-turn | 564 / 900 | 0.69 km/h |

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/driving` 的 **7/7 题**，**6/7 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。7 题均以 `done` 结束。`driving-highway-overtake` 是唯一零分任务。[全套运行日志](../../../runs/robouse-driving-7-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-driving-7-codex/driving-highway-overtake__codex__a7f5f7/result.json)
