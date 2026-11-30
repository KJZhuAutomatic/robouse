# Embodied Playground 后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/embodied-playground-venv/bin/python`，源码和资产放在 `/root/.cache/robouse/embodied-playground/`。** 当前 Robo Use 0.6.1 主环境负责下载、运行 oracle 和记录结果，独立的 Python 3.11 worker 负责 MuJoCo 仿真。本机采用 OSMesa 做 CPU 离屏渲染。验收只选 `ep-launch-a007-c1` 和 `ep-launch-a055-c4`，各运行一次。[项目安装规范](../../suites/embodied-playground.md#setup) · [后端启动代码](../../../src/robouse/backends/embodied_playground/backend.py#L86)

## 1. 创建 worker 并安装固定依赖

- [x] 各节在同一 Bash 会话执行。本机已有持久 CPython 3.11.16、uv 0.12.1 和 `libOSMesa.so.8`。套件目录名用连字符 `embodied-playground`，配置项用下划线 `ROBOUSE_EMBODIED_PLAYGROUND_PYTHON` 和 `ROBOUSE_EMBODIED_PLAYGROUND_SOURCE`。结果写入新建的 `runs/embodied-playground-install-check.*`，避免混入以往试验。[路径配置](../../../src/robouse/config.py#L85)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.11.16-linux-x86_64-gnu/bin/python3.11
CACHE=/root/.cache/robouse
VENV=$CACHE/embodied-playground-venv
PY=$VENV/bin/python
SRC=$CACHE/embodied-playground
REV=45993d432ae58a9f3dd05dc2ff3c6e16eb39198f
cd "$REPO"
export PATH="$MAIN:$PATH"
export ROBOUSE_EMBODIED_PLAYGROUND_PYTHON="$PY" ROBOUSE_EMBODIED_PLAYGROUND_SOURCE="$SRC"
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
mkdir -p "$CACHE" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/embodied-playground-install-check.XXXXXXXX")
if [[ ! -e "$VENV" ]]; then "$UV" venv --python "$BASE" "$VENV"; fi
"$PY" -I -c 'import sys; assert sys.prefix == sys.argv[1] and sys.version_info[:2] == (3, 11)' "$VENV"
```

- [x] 项目固定 MuJoCo 3.3.7、Gymnasium 1.2.1、NumPy 1.26.4、SciPy 1.15.3 和 Pillow 11.3.0。这五项与上游同一提交的运行时约束一致。采用上游的完整文件，同时固定其余九项间接依赖，并在 worker 解释器里验证 OSMesa 上下文。[上游 MuJoCo 运行时约束](https://github.com/Winniechen2002/Embodied-Playground/blob/45993d432ae58a9f3dd05dc2ff3c6e16eb39198f/env/runtime/mujoco-constraints.txt)

```bash
PINS=$CHECK/mujoco-constraints.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/Winniechen2002/Embodied-Playground/$REV/env/runtime/mujoco-constraints.txt" -o "$PINS"
printf '%s  %s\n' 1a829d11cd203b23059595af8a18493eaefa24146381f0227dcfb0534807c565 "$PINS" | sha256sum -c -
"$UV" pip install --python "$PY" -r "$PINS"
"$UV" pip check --python "$PY"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
"$PY" -I - "$PINS" <<'PY'
import sys
from importlib.metadata import version
from pathlib import Path
import mujoco

for line in Path(sys.argv[1]).read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        name, pin = line.split("==")
        assert version(name) == pin, name
ctx = mujoco.GLContext(64, 64)
ctx.make_current()
ctx.free()
PY
```

## 2. 获取并校验 107 个源码和资产文件

- [x] 使用主环境的专用下载入口。项目清单共 34,681,664 字节，其中 40 个文件来自 GitHub 原始文件服务，67 个来自 Git LFS。下载保留源码目录结构、Panda 模型、纹理和许可文件。worker 从 `$SRC/source/agentbench` 导入 `agentbench_mujoco`。[项目资产清单](../../../assets/embodied-playground/provenance.json) · [下载和完整性检查](../../../src/robouse/backends/embodied_playground/source.py#L64)

```bash
"$MAIN/robouse" fetch-assets --embodied-playground
"$MAIN/python" -I - "$PY" "$SRC" "$REV" <<'PY'
import hashlib, sys
from pathlib import Path
from robouse import config
from robouse.backends.embodied_playground import source

py, src, revision = sys.argv[1:]
assert config.sim_python("embodied_playground", "embodied-playground") == Path(py)
assert source.root() == Path(src) and source.manifest()["revision"] == revision
assert hashlib.sha256(source.manifest_path().read_bytes()).hexdigest() == "d2300699042092871e77db6dfe138b21e5eba3658fc44561875573f3ee9b91ce"
assert len(source.manifest()["files"]) == 107 and source.download_bytes() == 34_681_664
missing, stale = source.missing(), source.stale()
assert not missing and not stale, {"missing": missing, "wrong_sha256": stale}
assert (source.package_parent() / "agentbench_mujoco" / "campaign_env.py").is_file()
PY
```

若下载中断或校验发现差异，重跑本节即可。下载器会复用哈希匹配的文件，对缺失或不匹配的文件重新下载，校验通过后再放到目标路径。后端启动时还会检查清单中的文件是否齐全，并再次校验 Python 模块。[下载器实现](../../../src/robouse/backends/embodied_playground/source.py#L80)

## 3. 只运行两个 oracle 任务

| 任务 | 选择依据 | 种子 / 步数预算 |
|---|---|---|
| [ep-launch-a007-c1](../../../tasks/embodied-playground/ep-launch-a007-c1/task.md) | Easy，条件 1。项目安装文档用它验证新环境 | 0 / 7500 |
| [ep-launch-a055-c4](../../../tasks/embodied-playground/ep-launch-a055-c4/task.md) | Hard，双球接力的条件 4，覆盖第二种场景及其配置 | 0 / 7500 |

- [x] 由主环境按任务定义使用默认种子，串行各执行一次，关闭重试。保留 worker 标准错误输出，方便查看各 trial 的 `episode/server.log`。

```bash
export ROBOUSE_EMBODIED_PLAYGROUND_QUIET=0
env -u DISPLAY "$MAIN/robouse" run-many --tasks "$REPO/tasks/embodied-playground" --harness oracle \
    --include ep-launch-a007-c1 --include ep-launch-a055-c4 \
    --epochs 1 --concurrency 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** 每个任务在预算内第一次满足上游成功条件时自动结束，应得到 `reward=1`、`outcome=success_reached`、`exception=null`。以 `episode/result.json` 中的 `success` 和 `success_ever` 核对首次达标判分，再从各自的 `recording.mp4` 解码一帧确认相机出图。两段录像均取自这两次试验。[首次成功判分](../../../src/robouse/core/session.py#L167) · [项目验收记录](../../suites/embodied-playground.md#checks)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path
import imageio.v2 as imageio
import numpy as np

out = Path(sys.argv[1])
expected = {"ep-launch-a007-c1", "ep-launch-a055-c4"}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == expected, rows
for r in rows:
    assert r["reward"] == 1 and r["outcome"] == "success_reached" and r["exception"] is None, r
    episode = out / r["trial"] / "episode"
    ep = json.loads((episode / "result.json").read_text())
    assert ep["task"] == r["task"] and ep["seed"] == 0 and ep["success_mode"] == "first", ep
    assert ep["success"] is True and ep["success_ever"] is True, ep
    assert 0 < r["steps"] == ep["steps_used"] <= ep["max_steps"] == 7500, ep
    with imageio.get_reader(str(episode / "recording.mp4"), format="FFMPEG") as video:
        frame = video.get_data(0)
    assert frame.ndim == 3 and frame.shape[2] == 3 and np.any(frame != frame[0, 0]), frame.shape
    print(r["task"], r["outcome"], r["steps"], frame.shape)
PY
```

**制订时已核对（2026-11-30）**　当时本机尚缺 worker 和全部 107 个上游文件。已用持久 CPython 3.11.16 解析完整的 14 项依赖，并从 GitHub 原始文件服务与 Git LFS 各抽样核对一份文件。CLI 预演只选中上述两题，各一次、并发 1、重试 0。

## 本机验收结果（2026-11-30）

Python 3.11.16 worker 的 14 项固定依赖逐项匹配，OSMesa 上下文检查通过。107 个源码及资产文件全部通过 SHA-256 校验。

两项 oracle 均使用种子 0，各运行一次，零重试。每项均以 `reward=1`、`outcome=success_reached`、`exception=null` 结束，且 `success` 和 `success_ever` 均为真。两段录像均成功解码出 640 × 400 的非单色 RGB 首帧。

| 任务 | 使用步数 / 预算 | 本机录像 |
|---|---:|---|
| `ep-launch-a007-c1` | 475 / 7500 | [MP4](../../../runs/embodied-playground-install-check.rH8y5EZt/oracle/ep-launch-a007-c1__oracle__2a46e1/episode/recording.mp4) |
| `ep-launch-a055-c4` | 521 / 7500 | [MP4](../../../runs/embodied-playground-install-check.rH8y5EZt/oracle/ep-launch-a055-c4__oracle__49105b/episode/recording.mp4) |

[运行日志](../../../runs/embodied-playground-install-check.rH8y5EZt/oracle/run_log.jsonl) · [已安装依赖](../../../runs/embodied-playground-install-check.rH8y5EZt/installed.txt)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/embodied-playground` 的 **24/24 题**，**12/24 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。12 题达到 `success_reached`。10 题以 `done` 结束但未得分，`ep-launch-a010-c3` 和 `ep-launch-a010-c4` 两题以 `agent_timeout` 结束。[全套运行日志](../../../runs/robouse-embodied-playground-24-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-embodied-playground-24-codex/ep-launch-a007-c1__codex__7218a2/result.json)
