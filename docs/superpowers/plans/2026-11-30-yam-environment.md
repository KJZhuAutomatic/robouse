# YAM 后端安装与验收计划

**目标路径已确认。** 本机以 root 运行，当前未设置 `ROBOUSE_CACHE_DIR` 或 `ROBOUSE_YAM_PYTHON`。项目规定的缓存根目录为 `~/.cache/robouse`，YAM 后端通过 `config.sim_python("yam")` 启动子进程，本机实际解析为 **`/root/.cache/robouse/yam-venv/bin/python`**。如需覆盖配置，`ROBOUSE_YAM_PYTHON` 优先，其次才根据 `ROBOUSE_CACHE_DIR` 拼接路径。[作者的安装命令](../../suites/yam.md#setup) · [路径解析](../../../src/robouse/config.py#L275) · [后端调用](../../../src/robouse/backends/yam/backend.py#L59)

**本机状态（2026-11-30）**　目标 venv 已按默认路径安装。已有 uv 0.12.1、可建环境的 CPython 3.12.13、OSMesa 离屏渲染库，以及带 pytest 的 Robo Use 0.6.1 主环境。主环境的 MuJoCo 是 3.3.0，无法编译 Dream Labs 场景的无质量机械臂基座。作者对 YAM 的安装命令固定为 Python 3.12、MuJoCo 3.16.0 和 Dream Labs 1.0.0；NumPy、Pillow 的版本交由安装时解析。[场景兼容性及实测版本](../../suites/yam.md#dual-yam-suite-dream-labs-station-scene-and-the-dream-harness)

## 1. 核对路径并安装

- [x] 在同一个 Bash 会话依次执行以下命令。首次安装时确认目标目录尚未创建。若执行中断，核对已有目标的 `pyvenv.cfg`、Python 3.12 版本及 `sys.prefix` 后，可从两条 `uv pip install` 重试。

```bash
set -euo pipefail
REPO=/opt/data/private/robouse
MAIN=/home/miniconda3/robouse-envs/robouse/bin
UV=/root/.local/bin/uv
BASE=/root/.local/share/uv/python/cpython-3.12-linux-x86_64-gnu/bin/python3.12
VENV=/root/.cache/robouse/yam-venv
PY=$VENV/bin/python
cd "$REPO"
export PATH="$MAIN:$PATH"
"$MAIN/python" -c 'import sys; from robouse import config; path = config.sim_python("yam"); print(path); assert str(path) == sys.argv[1]' "$PY"
test ! -e "$VENV"
"$UV" venv --python "$BASE" "$VENV"
"$UV" pip install --python "$PY" mujoco==3.16.0 numpy pillow
"$UV" pip install --python "$PY" --no-deps dreamlabs==1.0.0
```

`--no-deps` 只用于第二次安装。worker 直接读取 Dream Labs wheel 中的 `dream_examples/yam_mujoco/yam_env.py`、网格和纹理，MuJoCo、NumPy 和 Pillow 提供模拟及图像处理能力。本地后端、oracle 和 noop 都可在没有 DreamAPI 密钥的情况下运行。如后续使用云端 `--harness dream`，作者另外指定 `/root/.cache/robouse/dream-venv`、`dreamlabs-client==1.0.0` 和 Dream 凭据。[worker 加载逻辑](../../../src/robouse/backends/yam/worker.py#L39) · [Dream Labs 官方发行包](https://pypi.org/project/dreamlabs/1.0.0/#files) · [客户端配置](../../suites/yam.md#setup)

## 2. 检查解释器、场景文件和离屏渲染

- [x] 为本次验收选择主机已有的 OSMesa，记录实际安装版本。以下检查会验证 Python 隔离、发行包版本和场景入口，随后用主环境的 pytest 通过真实子进程创建 YAM 场景。

```bash
export ROBOUSE_YAM_PYTHON="$PY"
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
export ROBOUSE_YAM_QUIET=0
mkdir -p "$REPO/runs"
CHECK=$(mktemp -d "$REPO/runs/yam-install-check.XXXXXXXX")
"$UV" pip freeze --python "$PY" > "$CHECK/worker-packages.txt"
"$PY" - "$VENV" <<'PY'
import sys
from importlib.metadata import distribution
from pathlib import Path
import mujoco, numpy, PIL

assert sys.version_info[:2] == (3, 12) and Path(sys.prefix) == Path(sys.argv[1])
assert mujoco.__version__ == "3.16.0"
dist = distribution("dreamlabs")
assert dist.version == "1.0.0"
scene = Path(dist.locate_file("dream_examples/yam_mujoco"))
assert (scene / "yam_env.py").is_file() and (scene / "assets/yam.urdf").is_file()
print(scene, "NumPy", numpy.__version__, "Pillow", PIL.__version__)
PY
"$MAIN/python" -m pytest -q -rs tests/test_yam.py
```

**通过标准为 3 passed、0 skipped。** 项目测试覆盖双臂 14 维动作、三路相机登记、抓取接触判定，以及顶视相机实际渲染与投影的一致性。解释器缺失时 pytest 会跳过这 3 项；`robouse doctor` 的 YAM 项只检查解释器路径是否存在。[后端测试](../../../tests/test_yam.py#L11) · [doctor 检查](../../../src/robouse/cli/doctor.py#L112)

## 3. 从正式 CLI 验收 9 个任务

- [x] 先在默认布局用 oracle 把苹果放进碗里。检查输出为 `reward=1`、`steps>0`、`exception=null`。这一步贯通主程序、worker、任务资源和判分器。[苹果入碗任务](../../../tasks/yam/yam-apple-to-bowl/task.md)

```bash
"$MAIN/robouse" run --task "$REPO/tasks/yam/yam-apple-to-bowl" \
    --harness oracle --out "$CHECK/single"
```

- [x] 单题通过后，分别运行 oracle 和 noop，保留两组独立结果。9 个任务覆盖苹果、橙子和香蕉的三种目标操作，每种有三个布局。作者在 macOS 实测 oracle 9/9、noop 0/9。Linux 本机以相同得分和两组均无运行异常作为验收条件。[作者验收记录](../../suites/yam.md#tasks)

```bash
for harness in oracle noop; do
    "$MAIN/robouse" run-many --tasks "$REPO/tasks/yam" --harness "$harness" \
        --concurrency 1 --out "$CHECK/$harness"
done
"$MAIN/python" - "$REPO/tasks/yam" "$CHECK" <<'PY'
import json, sys
from pathlib import Path

tasks, results = map(Path, sys.argv[1:])
expected = {task.parent.name for task in tasks.glob("*/task.md")}
assert len(expected) == 9
for harness, reward in (("oracle", 1), ("noop", 0)):
    log = results / harness / "run_log.jsonl"
    rows = [json.loads(line) for line in log.read_text().splitlines()]
    assert len(rows) == 9 and {row["task"] for row in rows} == expected, log
    for row in rows:
        assert row["exception"] is None and row["reward"] == reward, row
        if harness == "oracle":
            assert row["steps"] > 0, row
    print(harness, f'{sum(row["reward"] == 1 for row in rows)}/9', log)
PY
```

**故障定位**　若报解释器缺失或出现 3 skipped，先核对主程序解析路径以及 `test -x "$PY"`。若遇到 `body mass is too small`，用 `"$PY" -c 'import mujoco; print(mujoco.__version__)'` 核对 worker。若缺场景文件，复查指定 wheel；若只在出图或投影测试失败，检查两个 OpenGL 环境变量是否在 Python 启动前设置为 `osmesa`。CLI 阶段的 worker 错误可在对应 trial 的 `episode/server.log` 中查看。

## 本机安装验收（2026-11-30）

安装执行者已确认按本计划完成验收。本机 worker 为 Python 3.12.13，实查 Dream Labs 1.0.0、MuJoCo 3.16.0、NumPy 2.5.5、Pillow 13.0.0。独立验收目录已清理，实验目录中未保留 pytest 输出、单题冒烟日志和两组九题 oracle / noop 原始日志。

## Codex 全套实验（2026-11-30）

默认 Codex harness（`gpt-6.2-astra`）覆盖 `tasks/yam` 的 **9/9 题**，**9/9 题获得 `reward=1`**。每题的最终 trial 都有仿真步数，均为 `completed`、`exception=null`。9 题均以 `done` 结束。[全套运行日志](../../../runs/robouse-yam-9-codex/run_log.jsonl) · [单题结果与模型](../../../runs/robouse-yam-9-codex/yam-apple-to-bowl__codex__35a718/result.json)
