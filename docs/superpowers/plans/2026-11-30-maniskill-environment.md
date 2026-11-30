# ManiSkill 后端安装与两任务验收计划

**本地 worker 的目标解释器为 `/root/.cache/robouse/maniskill-venv/bin/python`。** 本计划适用于当前仓库的 `tasks/maniskill`。Robo Use 0.6.1 主程序通过子进程调用独立的 Python 3.12 环境，使用单环境 CPU PhysX 仿真、CPU PyTorch 逆运动学和 SAPIEN Vulkan 渲染。Panda 机器人、桌面和两题的物体均由 ManiSkill wheel 提供，安装完成后可以离线运行。[套件本地安装说明](../../suites/maniskill.md#setup-macos-or-linux-no-gpu) · [worker 创建场景](../../../src/robouse/backends/maniskill/worker.py#L109) · [作者的 Linux 运行时配方](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/maniskill/Dockerfile)

## 1. 配置本机 Vulkan 软件渲染

- [x] 在同一个 Bash 会话执行各节。本机为 Linux x86_64，已有持久 CPython 3.12.13、uv 0.12.1，以及 GL、EGL 和 GLib。当前缺少 Vulkan 加载器、驱动和诊断工具。已用本机软件源的三个候选包临时解包验证，Mesa 23.2.1 可在无显示器时枚举 `llvmpipe`，并报告 SAPIEN 所需的 `descriptorBindingPartiallyBound = true`。作者镜像使用 Debian trixie 的 Mesa 25，本机沿用已实测的 Mesa 23.2.1。[Mesa 对应版本的特性声明](https://gitlab.freedesktop.org/mesa/mesa/-/blob/mesa-23.2.1/src/gallium/frontends/lavapipe/lvp_device.c#L339)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.12.13-linux-x86_64-gnu/bin/python3.12
CACHE=/root/.cache/robouse
VENV=$CACHE/maniskill-venv
PY=$VENV/bin/python
WHEELS=$CACHE/maniskill-downloads
cd "$REPO"
export PATH="$MAIN:$PATH"
mkdir -p "$WHEELS" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/maniskill-install-check.XXXXXXXX")
apt-get --no-install-recommends --no-remove install -y libvulkan1 mesa-vulkan-drivers vulkan-tools
export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.x86_64.json
export VK_DRIVER_FILES="$VK_ICD_FILENAMES"
export XDG_RUNTIME_DIR="$CHECK/xdg"
install -d -m 700 "$XDG_RUNTIME_DIR"
test -r "$VK_ICD_FILENAMES"
env -u DISPLAY vulkaninfo > "$CHECK/vulkaninfo.txt" 2> "$CHECK/vulkaninfo.stderr"
grep -Ei 'deviceName[[:space:]]*=.*llvmpipe' "$CHECK/vulkaninfo.txt"
grep -Ei 'descriptorBindingPartiallyBound[[:space:]]*=[[:space:]]*true' "$CHECK/vulkaninfo.txt"
```

## 2. 安装作者锁定的 Python 依赖

- [x] 创建或复用专用 venv。主程序从 `ROBOUSE_MANISKILL_PYTHON` 定位 worker。两者各自使用自己的 Python 包。[后端查找逻辑](../../../src/robouse/backends/maniskill/backend.py#L84)

```bash
if [[ ! -e "$VENV" ]]; then "$UV" venv --python "$BASE" "$VENV"; fi
"$PY" -I -c 'import sys; assert sys.version_info[:2] == (3, 12) and sys.prefix == sys.argv[1]' "$VENV"
export ROBOUSE_MANISKILL_PYTHON="$PY" ROBOUSE_MANISKILL_QUIET=0
export MS_SKIP_ASSET_DOWNLOAD_PROMPT=1 GIT_PYTHON_REFRESH=quiet
"$MAIN/python" -I -c 'import sys, imageio_ffmpeg, robouse.backends.maniskill; from robouse import config; assert str(config.sim_python("maniskill")) == sys.argv[1]' "$PY"
```

- [x] 获取作者的 78 项运行依赖锁，以及本机架构的三个核心 wheel。以下使用 PyTorch 官方 R2 下载地址和 PyPI 发布文件，下载函数校验 SHA-256 后写入缓存。已校验的本地文件可复用。[固定依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/maniskill/requirements-maniskill.txt) · [PyTorch CPU 索引](https://download-r2.pytorch.org/whl/cpu/torch/) · [SAPIEN 3.0.3](https://pypi.org/project/sapien/3.0.3/#files) · [ManiSkill 3.0.1](https://pypi.org/project/mani-skill/3.0.1/#files)

```bash
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$CHECK/requirements-maniskill.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/maniskill/requirements-maniskill.txt" -o "$LOCK"
printf '%s  %s\n' 325597be1745ea85ed9cc106246b1c7e2c718ab3877efcdb4e1d43fa2ec30b54 "$LOCK" | sha256sum -c -
"$MAIN/python" -I - "$WHEELS" <<'PY'
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit
from robouse.lib.download import fetch

files = [
    ("https://download-r2.pytorch.org/whl/cpu/torch-2.14.0%2Bcpu-cp312-cp312-manylinux_2_28_x86_64.whl",
     "a09987c95ec4cffdb6df798d3d641558110a334cfccce22f2f046d83142bc260"),
    ("https://files.pythonhosted.org/packages/75/37/9b1c6fd9696225600d42b9f9b6727450283e4d4bbd1e665195b563d8f64b/sapien-3.0.3-cp312-cp312-manylinux_2_28_x86_64.whl",
     "98200797b2ac41bda48ca21cf89c9ebeb6a20e84f584013378ba45c844425ca5"),
    ("https://files.pythonhosted.org/packages/4a/44/cac08a55040c45f31e18cdc09a9dcc74bbd053fa36eb78c527d0318862bb/mani_skill-3.0.1-py3-none-any.whl",
     "685de2f03c300b1ede49881a1bf6306ad062082d39c8d3be8b8e85603f32e33a"),
]
for url, digest in files:
    name = unquote(Path(urlsplit(url).path).name)
    fetch(url, Path(sys.argv[1]) / name, digest)
    print(name, digest)
PY
```

- [x] 将 CPU torch wheel 和锁文件交给 uv 一次解析，再按镜像配方用 `--no-deps` 安装 SAPIEN 和 ManiSkill。项目 oracle 自带控制器，Linux 发行包声明的额外运动规划依赖 `mplib` 不参与运行。已核对该 x86_64 SAPIEN wheel 内没有需替换的私有 `librt-*`。安装后逐项核对实际版本、CPU 构建和 Panda 资产。[项目依赖说明](../../suites/maniskill.md#setup-macos-or-linux-no-gpu)

```bash
"$UV" pip install --python "$PY" -r "$LOCK" \
    "$WHEELS/torch-2.14.0+cpu-cp312-cp312-manylinux_2_28_x86_64.whl"
"$UV" pip install --python "$PY" --no-deps \
    "$WHEELS/sapien-3.0.3-cp312-cp312-manylinux_2_28_x86_64.whl" \
    "$WHEELS/mani_skill-3.0.1-py3-none-any.whl"
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
"$PY" -I - "$LOCK" <<'PY'
import sys
from importlib.metadata import version
from pathlib import Path
import gymnasium as gym
import mani_skill.envs
import sapien, torch

for line in Path(sys.argv[1]).read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        name, pin = line.split("==")
        assert version(name) == pin, name
assert version("torch") == "2.14.0+cpu" and torch.version.cuda is None
assert version("sapien") == "3.0.3" and version("mani-skill") == "3.0.1"
assert (Path(mani_skill.__file__).parent / "assets/robots/panda/panda_v2.urdf").is_file()
for task in ("PickCube-v1", "RollBall-v1"):
    assert gym.spec(task).id == task
PY
```

### 本机 x86_64 wheel 的 lavapipe 设备选择

本机 SAPIEN 3.0.3 把可渲染的 llvmpipe 枚举为 `pci:0000:00:00.0`。`cuda:0` 和 `cpu` 均无法在该 ICD 上创建渲染器。以下设置仅在专用 venv 选中第 1 节的 lavapipe ICD 时生效。每次新开 Bash 会话运行这两个任务时，需沿用第 1 节的 Vulkan 环境变量。重新安装 ManiSkill wheel 后，在运行 oracle 前重放这项修正。[设备映射补丁](../../../runs/maniskill-install-check.nVAVZXyb/lavapipe-device.patch)

```bash
BACKEND=$VENV/lib/python3.12/site-packages/mani_skill/envs/utils/system/backend.py
BEFORE=ee5910ed020dc4f7883c9f259735e1dd621de068ccc0a723be765e0cbe4980ef
AFTER=3a7913d59983f8b051e55bc1ef2d47d4c95aef7a3881e850bdece212089e0852
if [[ "$(sha256sum "$BACKEND" | cut -d' ' -f1)" == "$BEFORE" ]]; then
    patch -d "$VENV" -p1 <<'PATCH'
--- a/lib/python3.12/site-packages/mani_skill/envs/utils/system/backend.py
+++ b/lib/python3.12/site-packages/mani_skill/envs/utils/system/backend.py
@@ -3,0 +4 @@
+import os
@@ -43,0 +45,5 @@
+
+
+# SAPIEN 3.0.3 on this x86_64 host exposes lavapipe as a PCI render device.
+if os.environ.get("VK_DRIVER_FILES", os.environ.get("VK_ICD_FILENAMES")) == "/usr/share/vulkan/icd.d/lvp_icd.x86_64.json":
+    render_backend_name_mapping["gpu"] = "pci:0000:00:00.0"
PATCH
fi
printf '%s  %s\n' "$AFTER" "$BACKEND" | sha256sum -c -
```

## 3. 只验收两个任务

两题都用任务自带的种子 1，预算各为 300 步。它们分别验证末态保持和首次达标两种判分路径。SAPIEN 的实际渲染用这两次试验产生的录像验证。[任务与项目 oracle 记录](../../suites/maniskill.md#tasks)

| 任务 | 通过条件 | 预期结束状态 |
|---|---|---|
| [maniskill-pick-cube](../../../tasks/maniskill/maniskill-pick-cube/task.md) | 抓起红方块并停在空中目标。`robo done` 后保持 10 步，方块中心仍在目标 2.5 cm 内，各臂关节速度低于 0.2 rad/s | `done` |
| [maniskill-roll-ball](../../../tasks/maniskill/maniskill-roll-ball/task.md) | 推球穿过桌面。球心在桌面平面首次进入半径 10 cm 的目标区域即成功 | `success_reached` |

- [x] 从主环境串行运行，两题各一次，结果写入第 1 节新建的目录。

```bash
env -u DISPLAY "$MAIN/robouse" run-many --tasks "$REPO/tasks/maniskill" --harness oracle \
    --include maniskill-pick-cube --include maniskill-roll-ball \
    --concurrency 1 --epochs 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** 两条记录均须在预算内得到 `reward=1`、`exception=null`，且结束状态与表格一致。拾块核对最终 `judge_detail.success`，滚球核对首次命中的 `success_ever`。两段录像各解码一帧，确认无显示器下相机实际输出了有画面内容的 RGB 图像。[末态与首次达标判分](../../../src/robouse/core/session.py#L557) · [worker 相机实现](../../../src/robouse/backends/maniskill/worker.py#L371)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path
import imageio.v2 as imageio
import numpy as np

out = Path(sys.argv[1])
expected = {"maniskill-pick-cube": "done", "maniskill-roll-ball": "success_reached"}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == set(expected), rows
for r in rows:
    assert r["reward"] == 1 and r["exception"] is None and r["outcome"] == expected[r["task"]], r
    assert 0 < r["steps"] <= 300, r
    episode = out / r["trial"] / "episode"
    ep = json.loads((episode / "result.json").read_text())
    assert ep["success"] is True and ep["seed"] == 1 and ep["task"] == r["task"], ep
    if r["task"] == "maniskill-pick-cube":
        assert ep["judge_detail"]["success"] is True, ep
    else:
        assert ep["success_ever"] is True, ep
    with imageio.get_reader(str(episode / "recording.mp4"), format="FFMPEG") as video:
        frame = video.get_data(0)
    assert frame.ndim == 3 and frame.shape[2] == 3 and np.any(frame != frame[0, 0]), frame.shape
    print(r["task"], r["outcome"], r["steps"], frame.shape)
PY
```

如出现 `ErrorIncompatibleDriver` 或 `Failed to find a supported physical device`，先核对本会话的 ICD 路径和 `$CHECK/vulkaninfo.txt`，再看对应 trial 的 `episode/server.log`。若试验跑完但奖励为零，使用该题的结束状态、`episode/result.json` 和录像定位失败步骤。

**制订时已核对（2026-11-30）**　本机 APT 模拟安装只新增上述三个包。临时 Vulkan 探测已通过，uv 已为 CPython 3.12 解析全部 78 项锁定依赖和 CPU torch。`run-many --dry-run` 显示两题各一次、并发 1、重试 0。

## 本机验收记录（2026-11-30）

最终 oracle 验收 **2/2 通过**。两题均使用种子 1，串行执行，单轮、零自动重试。两条记录均为 `reward=1`、`exception=null`。关闭 `DISPLAY` 后，两段 MP4 各成功解码一帧，均为有图像内容的 384 × 384 RGB 帧。[最终运行日志](../../../runs/maniskill-install-check.nVAVZXyb/oracle-lavapipe/run_log.jsonl) · [录像解码记录](../../../runs/maniskill-install-check.nVAVZXyb/acceptance.log)

| 任务 | 步数 / 预算 | 结束状态 | 成功信号 |
|---|---:|---|---|
| [拾块](../../../runs/maniskill-install-check.nVAVZXyb/oracle-lavapipe/maniskill-pick-cube__oracle__c205ee/episode/result.json) | 54 / 300 | `done` | 保持后 `judge_detail.success=true`，方块在目标内、机械臂静止 |
| [滚球](../../../runs/maniskill-install-check.nVAVZXyb/oracle-lavapipe/maniskill-roll-ball__oracle__6a24a8/episode/result.json) | 144 / 300 | `success_reached` | 球首次进入目标区，`success_ever=true` |

专用环境使用 CPython 3.12.13、CPU PyTorch 2.14.0+cpu、SAPIEN 3.0.3 和 ManiSkill 3.0.1。78 项锁定依赖版本全部匹配，锁文件及三个 wheel 的 SHA-256 校验通过。Panda 资产与两项 Gymnasium 注册均通过预检。[安装清单](../../../runs/maniskill-install-check.nVAVZXyb/installed.txt) · [Vulkan 设备报告](../../../runs/maniskill-install-check.nVAVZXyb/vulkaninfo.txt)

首轮两题在场景初始化时均因 `cuda:0` 无法渲染而退出。应用第 2 节的本机设备映射后，两题在新的输出目录重新验收。[首轮运行日志](../../../runs/maniskill-install-check.nVAVZXyb/oracle/run_log.jsonl)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/maniskill` 的 **12/12 题**，**12/12 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。11 题以 `done` 结束，`maniskill-roll-ball` 以 `success_reached` 结束。[全套运行日志](../../../runs/robouse-maniskill-12-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-maniskill-12-codex/maniskill-lift-peg-upright__codex__95a687/result.json)
