# RoboCasa 后端安装与两任务验收计划

**目标解释器为 `/root/.cache/robouse/robocasa-venv/bin/python`。** 本机按项目安装脚本的目录部署 RoboCasa 1.0.1 和 robosuite 1.5.2，使用独立的 Python 3.12 worker 运行 MuJoCo 3.3.1。主程序沿用现有的 Robo Use 0.6.1。验收只运行厨房 7 的烤面包机和厨房 2 的削皮器入水槽，各一次 oracle。[项目安装脚本](../../../tools/setup/setup_robocasa.sh) · [套件说明与本地验收记录](../../suites/robocasa.md) · [作者的 Linux 运行时](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/robocasa/Dockerfile)

| 位置（相对于 `/root/.cache/robouse/`） | 用途 |
|---|---|
| `robocasa-src/`、`robosuite-src/` | 两个固定提交的源码，editable 安装后保留 |
| `robocasa-venv/` | 模拟器的解释器和 24 项锁定依赖 |
| `robocasa-src/robocasa/models/assets/` | RoboCasa 实际读取的纹理、厨房设施和物体 |
| `robocasa-downloads/` | 本计划保留已校验的 ZIP，下载中断后可按包重用 |

项目估计源码、运行环境和解压资产共约 4.7 GB。保留压缩包另占 1.86 GB，总计约 6.6 GB，另需预留 uv 下载与构建的临时空间。本机已装 Git、CA 证书、OSMesa、GL 和 GLib，缓存盘可用约 403 GiB。[项目磁盘用量说明](../../suites/robocasa.md#install-macos-works-about-47-gb)

## 1. 准备固定源码和专用解释器

- [x] 在同一 Bash 会话执行各节。项目的一键入口是 `tools/setup/setup_robocasa.sh`。以下将其中的步骤拆开，采用镜像中的完整依赖锁，并缓存 ZIP，便于重试。项目脚本的 `ROBOUSE_ROBOCASA_HOME` 控制安装位置，运行时的 `ROBOUSE_ROBOCASA_PYTHON` 控制解释器。[解释器选择逻辑](../../../src/robouse/backends/robocasa/backend.py#L115)

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.12.13-linux-x86_64-gnu/bin/python3.12
export ROBOUSE_ROBOCASA_HOME=/root/.cache/robouse
CACHE=$ROBOUSE_ROBOCASA_HOME
CASA=$CACHE/robocasa-src
SUITE=$CACHE/robosuite-src
VENV=$CACHE/robocasa-venv
PY=$VENV/bin/python
ASSETS=$CASA/robocasa/models/assets
ZIPS=$CACHE/robocasa-downloads
MANIFEST=$REPO/assets/robocasa/provenance.json
cd "$REPO"
export PATH="$MAIN:$PATH"
export ROBOUSE_ROBOCASA_PYTHON="$PY" ROBOUSE_ROBOCASA_QUIET=0
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
mkdir -p "$CACHE" "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/robocasa-install-check.XXXXXXXX")
"$MAIN/python" -I -c 'import sys, imageio_ffmpeg, robouse.backends.robocasa; from robouse import config; assert str(config.sim_python("robocasa")) == sys.argv[1]' "$PY"

checkout_pin() {
    local path=$1 url=$2 commit=$3
    if [[ ! -e "$path" ]]; then git init -q "$path"; fi
    test -d "$path/.git"
    if ! git -C "$path" rev-parse --verify HEAD >/dev/null 2>&1; then
        git -C "$path" fetch --depth 1 "$url" "$commit"
        git -C "$path" checkout --detach FETCH_HEAD
    fi
    test "$(git -C "$path" rev-parse HEAD)" = "$commit"
}
checkout_pin "$CASA" https://github.com/robocasa/robocasa.git 456174f62b89b8fca99eaaf33949c29fec9cfc2a
checkout_pin "$SUITE" https://github.com/ARISE-Initiative/robosuite.git 5ce6643f3092639d08f7b0f90ed1c6a84f50552c
if [[ ! -e "$VENV" ]]; then "$UV" venv --python "$BASE" "$VENV"; fi
"$PY" -I -c 'import sys; assert sys.version_info[:2] == (3, 12) and sys.prefix == sys.argv[1]' "$VENV"
```

## 2. 安装依赖和本地宏配置

- [x] 校验 RoboHub 固定版本的 worker 锁，按其安装顺序先装 24 项运行依赖，再从源码安装两个包。锁中包含 MuJoCo 3.3.1、NumPy 2.2.5、SciPy 1.18.1 和 Numba 0.67.0。`--no-deps` 让安装范围与作者的仿真镜像一致。仅在首次安装时创建 `macros_private.py`，复用环境时保留已有配置。[固定依赖锁](https://github.com/benchflow-ai/robohub/blob/a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9/templates/runtimes/robocasa/requirements-robocasa.txt) · [上游宏初始化脚本](https://github.com/robocasa/robocasa/blob/456174f62b89b8fca99eaaf33949c29fec9cfc2a/robocasa/scripts/setup_macros.py)

```bash
HUB=a03c07ba300a6e88bb3c00bc7ded200d9e52e8d9
LOCK=$CHECK/requirements-robocasa.txt
curl -fLsS --retry 3 "https://raw.githubusercontent.com/benchflow-ai/robohub/$HUB/templates/runtimes/robocasa/requirements-robocasa.txt" -o "$LOCK"
printf '%s  %s\n' 91ece49d5501da9781a6e0f4dcff690308f1413a97a63ce15b1fdaf13ff45d2e "$LOCK" | sha256sum -c -
"$UV" pip install --python "$PY" --no-deps -r "$LOCK"
"$UV" pip install --python "$PY" --no-deps -e "$SUITE" -e "$CASA"
if [[ ! -f "$CASA/robocasa/macros_private.py" ]]; then
    "$PY" "$CASA/robocasa/scripts/setup_macros.py"
fi
"$UV" pip freeze --python "$PY" > "$CHECK/installed.txt"
```

## 3. 安装项目规定的厨房资产

- [x] 从清单中固定的两个 Hugging Face 数据集修订下载全部 87 个 ZIP。两题都从这个资产子集构建完整厨房。逐包校验实际文件的 SHA-256 和字节数，再按 `extract_to` 解压进源码树，与 Git 已跟踪的设施 XML 合并。两个数据集均标注 CC BY 4.0，应保留源文件的 README 和署名。[项目资产清单](../../../assets/robocasa/provenance.json) · [RoboCasa 纹理](https://huggingface.co/datasets/robocasa/robocasa-assets/tree/1b92c3d02ca4354984fec961357db0bff7b32166) · [NVIDIA 厨房模型](https://huggingface.co/datasets/nvidia/PhysicalAI-Robotics-Manipulation-Objects-Kitchen-MJCF/tree/420a04af939c34873e6839a586b70844baf28aab)

| 类别 | ZIP 数 | 压缩字节数 | 解压位置（相对于资产根目录） |
|---|---:|---:|---|
| 厨房纹理 | 1 | 543,180,421 | `.` |
| Lightwheel 厨房设施 | 17 | 529,611,857 | `fixtures/` |
| Lightwheel 物体 | 69 | 791,492,986 | `objects/lightwheel/` |

```bash
printf '%s  %s\n' 10372e375dba93fcc328c4a8913cf222f47a4409ea702d74d42022b4eabc5ca4 "$MANIFEST" | sha256sum -c -
"$MAIN/python" -I - "$MANIFEST" "$ZIPS" "$ASSETS" <<'PY'
import json, sys, zipfile
from pathlib import Path
from robouse.lib.download import fetch

manifest, cache, assets = map(Path, sys.argv[1:])
entries = json.loads(manifest.read_text())["files"]
assert len(entries) == 87 and sum(e["bytes"] for e in entries) == 1_864_285_264
for i, entry in enumerate(entries, 1):
    archive = cache / entry["path"]
    fetch(entry["url"], archive, entry["sha256"], timeout=300)
    assert archive.stat().st_size == entry["bytes"], archive
    with zipfile.ZipFile(archive) as z:
        z.extractall(assets / entry["extract_to"])
    print(f'{i}/87 {entry["path"]}', flush=True)
PY
```

网络中断后可重跑本节。下载函数会核对已缓存的 ZIP，仅重新获取缺失或哈希不符的文件。重新解压也会补齐中断时尚未写完的资产。[项目下载函数](../../../src/robouse/lib/download.py#L22)

## 4. 预检两份场景记录，再各运行一次 oracle

- [x] 验证 worker 导入的源码、锁定版本和 OSMesa 上下文。RoboCasa 的位置随机化仅凭种子无法复原，后端用 `episodes/<任务 ID>.json` 重放实际布局。检查两份记录及其引用的每个物体 XML，包含场景中的干扰物。[布局重放逻辑](../../../src/robouse/backends/robocasa/backend.py#L127)

```bash
EPISODES=$REPO/src/robouse/backends/robocasa/episodes
"$PY" -I - "$LOCK" "$CASA" "$SUITE" "$EPISODES" <<'PY'
import json, sys
from importlib.metadata import version
from pathlib import Path
import mujoco, robocasa, robocasa.models, robosuite

lock, casa, suite, episodes = map(Path, sys.argv[1:])
for line in lock.read_text().splitlines():
    if line.strip() and not line.startswith("#"):
        name, pin = line.split("==")
        assert version(name) == pin, name
for pkg, tree, pin in ((robocasa, casa, "1.0.1"), (robosuite, suite, "1.5.2")):
    assert Path(pkg.__file__).resolve().parent == tree / pkg.__name__ and pkg.__version__ == pin
assets = Path(robocasa.models.assets_root).resolve()
assert assets == casa / "robocasa/models/assets"
for task, kitchen in (("robocasa-turn-on-toaster-kitchen7", 7), ("robocasa-pick-place-counter-to-sink-kitchen2", 2)):
    meta = json.loads((episodes / f"{task}.json").read_text())
    assert meta["layout_id"] == meta["style_id"] == kitchen and meta["object_cfgs"], task
    for obj in meta["object_cfgs"]:
        path = assets / obj["info"]["mjcf_path"]
        assert path.is_file(), path
ctx = mujoco.GLContext(64, 64)
ctx.make_current()
ctx.free()
PY
```

| 任务 | 布局及预算 | `robo done` 后保持 10 步的通过条件 |
|---|---|---|
| [robocasa-turn-on-toaster-kitchen7](../../../tasks/robocasa/robocasa-turn-on-toaster-kitchen7/task.md) | 厨房与风格 7，seed 0，300 步 | 拉杆压至至少 90% 行程触发锁定，结算时装有面包的槽位仍开启 |
| [robocasa-pick-place-counter-to-sink-kitchen2](../../../tasks/robocasa/robocasa-pick-place-counter-to-sink-kitchen2/task.md) | 厨房与风格 2，seed 0，800 步 | 削皮器已放入水槽盆内，夹爪与它相距至少 25 cm |

- [x] 由主环境串行运行两次，使用新建输出目录。首次构建厨房会编译 robosuite 的 Numba 内核。[项目验收记录](../../suites/robocasa.md#validation)

```bash
env -u DISPLAY "$MAIN/robouse" run-many --tasks "$REPO/tasks/robocasa" --harness oracle \
    --include robocasa-turn-on-toaster-kitchen7 --include robocasa-pick-place-counter-to-sink-kitchen2 \
    --epochs 1 --concurrency 1 --retries 0 --out "$CHECK/oracle"
```

- [x] **通过标准为 2/2。** 每题在自己的预算内得到 `reward=1`、`outcome=done`、`exception=null`。核对每次 trial 的 `episode/result.json` 中最终 `success=true`，并从同次录像解码一帧，确认 OSMesa 实际渲染出了厨房。这两个任务使用 RoboCasa 的 `_check_success()` 判分。[worker 成功判定](../../../src/robouse/backends/robocasa/worker.py#L282)

```bash
"$MAIN/python" - "$CHECK/oracle" <<'PY'
import json, sys
from pathlib import Path
import imageio.v2 as imageio
import numpy as np

out = Path(sys.argv[1])
budgets = {"robocasa-turn-on-toaster-kitchen7": 300, "robocasa-pick-place-counter-to-sink-kitchen2": 800}
rows = [json.loads(line) for line in (out / "run_log.jsonl").read_text().splitlines()]
assert len(rows) == 2 and {r["task"] for r in rows} == set(budgets), rows
for r in rows:
    task = r["task"]
    assert r["reward"] == 1 and r["outcome"] == "done" and r["exception"] is None, r
    assert 0 < r["steps"] <= budgets[task], r
    episode = out / r["trial"] / "episode"
    ep = json.loads((episode / "result.json").read_text())
    assert ep["task"] == task and ep["seed"] == 0 and ep["success"] is True, ep
    with imageio.get_reader(str(episode / "recording.mp4"), format="FFMPEG") as video:
        frame = video.get_data(0)
    assert frame.ndim == 3 and frame.shape[2] == 3 and np.any(frame != frame[0, 0]), frame.shape
    print(task, r["outcome"], r["steps"], frame.shape)
PY
```

如厨房创建失败，先看对应 trial 的 `episode/server.log`，核对报错的资产路径及 `MUJOCO_GL`、`PYOPENGL_PLATFORM`。若可以运行但得分为零，用该 trial 的录像和 `episode/trace.jsonl` 对照表中的末态条件。

**制订时已核对（2026-11-30）**　本机 uv 已为 CPython 3.12 解析全部 24 项运行依赖。87 个 ZIP 的路径、大小和 SHA-256 均与两份上游固定修订的元数据吻合，三类资产的抽样请求均返回 ZIP 数据。`run-many --dry-run` 显示上述两题各一次、并发 1、重试 0。

## 本机安装验收（2026-11-30）

安装日志记录了 87/87 个资产包。种子 0 下，`robocasa-turn-on-toaster-kitchen7` 使用 76/300 步，`robocasa-pick-place-counter-to-sink-kitchen2` 使用 217/800 步。两项 oracle 均以 `done` 结束，`reward=1`、最终成功且无异常，两段录像均可解码出 384 × 288 的非单色 RGB 首帧。[Oracle 逐题日志](../../../runs/robocasa-install-check.2LP3OMat/oracle/run_log.jsonl) · [安装与录像检查日志](../../../runs/robocasa-install-check.2LP3OMat/install.log)

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/robocasa` 的 **24/24 题**，**23/24 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。24 题均以 `done` 结束。唯一零分任务为 `robocasa-pick-place-counter-to-sink-kitchen4`。[全套运行日志](../../../runs/robouse-robocasa-24-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-robocasa-24-codex/robocasa-close-kettle-lid-kitchen1__codex__0b4a94/result.json)
