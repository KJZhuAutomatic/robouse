# SmolVLA RTX 3090 部署与两机联调记录

**目标**　在当前 RTX 3090 主机部署 `HuggingFaceVLA/smolvla_libero` 推理服务，复用另一台主机已经安装的 Robo Use 与 LIBERO 实验环境。推理环境、源码和模型均放在仓库的 `.cache/smolvla-3090/`；本机不重复安装全部仿真后端。**固定锁安装和模型缓存已完成，GPU 启动与验收被宿主机 CUDA/UVM 故障阻断**；下方未勾选项均尚未验收。后端已确认为 `interactive41427`（`root@172.25.100.130:25429`），与本机共享仓库；只复用现有 `robouse-libero` 环境，未安装、升级或改动远端环境。

**连接与提交状态（2026-12-01，Asia/Shanghai）：** 历史远端预检和建隧道曾成功；原 SSH ControlMaster 已过期，当前无法认证，隧道不可用，GPU 与 CPU 两题均未执行。**按用户最新要求，CPU 验证即使成功也不提交，等待 GPU 验证通过后再提交；本次尚未创建 Git commit。** [当前远端状态记录](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/remote-current-status.md)

**交接状态：** 用户已指示准备后续交接，本轮不再继续测试。临时 `cpu-2` 服务及等待进程已在加载阶段停止，退出码均为 `130`；当前没有运行中的 GPU 或 CPU 推理服务。CPU 首轮通过的证据保留，GPU 和远端闭环仍未验收。后续恢复入口见 [SmolVLA 交接说明](2026-11-30-smolvla-handoff.md)。

## 1. 固定版本、边界和依据

| 项目 | 固定值或默认值 |
|---|---|
| 部署根目录 | `/opt/data/private/robouse/.cache/smolvla-3090`；脚本允许 `SMOLVLA_ROOT` 覆盖 |
| 推理主机 | NVIDIA RTX 3090，现有 NVIDIA 570 系列驱动 |
| Python / uv | Python 3.12；uv `0.11.30`；依赖使用下列 LeRobot 提交自带的 `uv.lock` |
| LeRobot | `e0d50211ef236143ae867228662b7dfaba554f02` |
| 策略模型 | `HuggingFaceVLA/smolvla_libero`，修订 `6721902bc4d61e50a3bfdb11dfb4cb626f05d102` |
| 视觉语言骨干 | `HuggingFaceTB/SmolVLM2-500M-Instruct`，修订 `4cde9d208e19519c36917aa170fffc7e381aa0ad` |
| 服务 / preset | 仓库 `lerobot_server.py`；`lerobot/smolvla_libero`；HTTP JSON；`127.0.0.1:8000` |
| 推理 / 调用 | CUDA，`n_action_steps=10`；episode 并发 `1`；客户端 `timeout_s=120`、`retries=1` |
| 首轮远端任务 | `libero-spatial-0`、`libero-object-0`，各一次；trial 重试 `0` |

依赖直接采用作者固定提交的 [uv.lock](https://github.com/huggingface/lerobot/blob/e0d50211ef236143ae867228662b7dfaba554f02/uv.lock)；Python 3.12 与 uv 0.11.30 对齐该提交的 [CI 配置](https://github.com/huggingface/lerobot/blob/e0d50211ef236143ae867228662b7dfaba554f02/.github/workflows/fast_tests.yml)。模型使用 [SmolVLA LIBERO 固定快照](https://huggingface.co/HuggingFaceVLA/smolvla_libero/tree/6721902bc4d61e50a3bfdb11dfb4cb626f05d102) 和 [SmolVLM2 固定快照](https://huggingface.co/HuggingFaceTB/SmolVLM2-500M-Instruct/tree/4cde9d208e19519c36917aa170fffc7e381aa0ad)。仅安装服务所需的 `smolvla` extra，保持原始数值精度和推理逻辑。

- [x] 核对仓库已有远端 VLA 架构、SmolVLA preset 和两题历史运行记录。[VLA 接口与历史记录](../../vla.md) · [preset](../../../src/robouse/harnesses/vla/presets.json) · [LIBERO 运行日志](../../../runs/robouse-libero-40-codex/run_log.jsonl)
- [x] 保持当前服务的 LIBERO 图像预处理、状态字段、动作映射和模型推理逻辑。双相机映射为 `agentview_image → image`、`robot0_eye_in_hand_image → image2`；姿态四元数按 `xyzw` 传入。[服务实现](../../../src/robouse/harnesses/vla/lerobot_server.py) · [LIBERO 观测与动作](../../suites/libero.md#action-and-observation)
- [x] 保存实际运行时版本、固定源码/锁文件摘要和安装清单；完成安装依赖与服务导入检查。GPU/驱动信息与故障诊断已记录，CUDA 运算仍未通过。[部署清单](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/deployment.json) · [源码与锁文件摘要](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/source-provenance.json) · [安装包清单](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/installed-packages.json) · [GPU 诊断](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cuda-diagnosis.md)

**必要的服务入口调整。** 当前服务原本固定监听 `0.0.0.0`，本机未发现可用的 `iptables` / `nft`。给服务增加可选 `--host` 参数并保留原默认值，部署 wrapper 显式传 `--host 127.0.0.1`，远端通过 SSH 隧道访问；这项调整只改变监听地址。GPU wrapper 仍强制 CUDA，并新增通过 `ctypes` 直接调用 `cuInit(0)` 的驱动检查：驱动失败时立即退出，不自动退回 CPU。uv 归档解压使用 `tar --no-same-owner`，适配当前 NFS 文件系统。

**历史成绩的使用范围。** 仓库文档记录此 checkpoint 在 `n_action_steps=10` 时为 LIBERO 26/40，CPU 曾成功完成上述两道首轮任务；当前 checkout 不含那些 SmolVLA 原始运行目录。已有 `runs/robouse-libero-40-codex/` 是 Codex harness 的历史记录，不能当作本次模型成绩。现有 LIBERO 任务使用 demonstration 初始状态，结果不等同于标准 LIBERO held-out 初始状态评测。

## 2. 安装、缓存和启动

部署根目录内的 `env/` 是专用 Python 环境，`lerobot/` 是固定源码，`huggingface/` 保存两个模型快照。`models.json` 保存模型修订、实际快照路径与各文件 SHA-256。本次安装与缓存已完成；以下安装命令保留为复建手册，GPU 启动命令待宿主机恢复后执行，当前无需重装依赖。

- [x] 以 `uv sync --locked --extra smolvla --no-default-groups` 完成 Python 3.12.13 环境安装；`uv pip check` 检查 75 个包通过，服务所需模块导入通过。[最终安装日志](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/setup-final.log)
- [x] 缓存两个固定模型快照并写出文件校验清单：策略 8 个文件、骨干 14 个文件。已为 tokenizer 的默认 Hub 查找固定本地缓存引用，服务启动使用离线缓存。[模型修订与逐文件 SHA-256](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/models.json) · [缓存日志](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cache.log)
- [ ] 验证 CUDA 可用、RTX 3090 上张量运算成功，再启动服务。首次 GPU 启动已失败，原因是宿主机 CUDA/UVM 故障；已保留 [启动记录](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/server-1-startup.json) 和 [服务日志](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/server-1.log)。
- [ ] 通过 `/health` 确认模型路径、`mode=libero` 和 `n_action_steps=10`；确认监听地址为回环地址。

```bash
cd /opt/data/private/robouse
bash tools/setup/setup_smolvla.sh
.cache/smolvla-3090/env/bin/python tools/setup/cache_smolvla.py

# 启动前确认专用 tmux 会话不存在；已有会话时先查看其状态，不重复启动。
tmux -L robouse-smolvla has-session -t smolvla

# 上一条返回“会话不存在”后启动。每次使用新的标签，保留每次启动证据。
SMOL_DEPLOY=/opt/data/private/robouse/runs/smolvla-deploy-20261130.4Y1tKrBm
SMOL_SERVICE_RUN=manual-$(date -u +%Y%m%d-%H%M%S)
.cache/smolvla-3090/env/bin/python "$SMOL_DEPLOY/start_server.py" "$SMOL_SERVICE_RUN"
```

实际启动器 [start_server.py](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/start_server.py) 使用专用 tmux socket 名 `robouse-smolvla` 和会话名 `smolvla`，在其中执行前台 wrapper。它默认等待最多 900 秒，可在启动命令末尾追加 `--timeout 秒数`（须为正数）覆盖，以容纳共享 NFS 上首次导入加载；期间如服务进程退出会立即报告失败。启动器核对 `/health` 的固定模型路径、动作步数和模式，并保存 `<标签>.log` 与 `<标签>-startup.json`；已有同名文件或服务会话时拒绝覆盖。首次 GPU 启动已发生的失败记录保持原值，不因等待上限调整而改写。不要直接把 `bash tools/ops/serve_smolvla.sh` 当作后台启动命令。以下命令均在推理本机执行，`SMOL_SERVICE_RUN` 应沿用本次启动的标签；新终端需先设置上述目录变量和实际标签。

```bash
# 状态：tmux 进程存在与 health 可用分别检查，二者不能相互替代。
tmux -L robouse-smolvla list-sessions
tmux -L robouse-smolvla list-panes -t smolvla -F '#{session_name} pid=#{pane_pid} command=#{pane_current_command}'
curl --noproxy '*' --fail --silent --show-error --max-time 5 http://127.0.0.1:8000/health
.cache/smolvla-3090/env/bin/python -m json.tool "$SMOL_DEPLOY/$SMOL_SERVICE_RUN-startup.json"

# 日志写入文件；attach/capture-pane 不会显示已经重定向的服务输出。
tail -n 80 "$SMOL_DEPLOY/$SMOL_SERVICE_RUN.log"
tail -n 80 -F "$SMOL_DEPLOY/$SMOL_SERVICE_RUN.log"
```

`tail -F` 的 `Ctrl-C` 仅退出日志查看，不停止推理进程。需要停止或重启时，先确保没有本机 smoke 或远端 episode 正在使用服务，然后只结束这个专用会话，保留日志；以下命令不操作 SSH 连接：

```bash
tmux -L robouse-smolvla kill-session -t smolvla
# 停止后此命令应返回非零，表示会话已不存在。
tmux -L robouse-smolvla has-session -t smolvla

# 离线重启；新标签生成独立日志和启动记录，不覆盖上一次验收证据。
SMOL_SERVICE_RUN=restart-$(date -u +%Y%m%d-%H%M%S)
.cache/smolvla-3090/env/bin/python "$SMOL_DEPLOY/start_server.py" "$SMOL_SERVICE_RUN"
```

wrapper 固定使用缓存模型、`HF_HUB_OFFLINE=1`、CUDA 和启动 seed `1000`，默认只监听 `127.0.0.1:8000`。本次启动器按该默认端口和部署根目录检查服务；本轮运维不要设置 `SMOLVLA_HOST`、`SMOLVLA_PORT` 或 `SMOLVLA_ROOT` 覆盖值。启动器失败时，先检查对应日志及 tmux 状态；它不会自动终止仍在加载的进程。安装入口：[setup_smolvla.sh](../../../tools/setup/setup_smolvla.sh) · 模型缓存：[cache_smolvla.py](../../../tools/setup/cache_smolvla.py) · 服务入口：[serve_smolvla.sh](../../../tools/ops/serve_smolvla.sh)。以上命令为运行手册，勾选状态与下方实际验收结果共同表示完成情况。

**下载缓慢时的固定版本恢复方式。** 本机首次 `uv sync` 下载较慢，已保存安装日志后停止该进程。辅助脚本 [download_smolvla_wheels.py](../../../tools/setup/download_smolvla_wheels.py) 从日志提取未完成包，读取并核对固定提交的原始 `uv.lock`，通过独立 HTTPS 连接续传官方 wheel，核验锁内 SHA-256。它只写共享 `wheelhouse/`；本次借用远端已有 Python/curl 下载，未在远端安装任何包。下载完成后，以下安装与同步命令仅在**推理本机**执行：

```bash
SMOL_ROOT=/opt/data/private/robouse/.cache/smolvla-3090
UV_CACHE_DIR="$SMOL_ROOT/uv-cache" "$SMOL_ROOT/bin/uv" pip install \
  --python "$SMOL_ROOT/env/bin/python" --no-deps --no-index \
  --find-links "$SMOL_ROOT/wheelhouse" --require-hashes \
  -r "$SMOL_ROOT/wheelhouse/requirements.txt"
bash /opt/data/private/robouse/tools/setup/setup_smolvla.sh
```

按包名、固定版本与锁哈希安装，随后再运行原始 `uv sync --locked`、依赖一致性和导入检查；不能用不同版本的包替代。下载来源、校验结果保存在 `wheelhouse/download-manifest.json` 与逐包日志中。

## 3. 本机 HTTP 推理验收

本节的命令和复选框针对 `127.0.0.1:8000` 的 CUDA 服务，当前因宿主机故障尚未执行。独立端口 `8001` 的临时 CPU 模型/协议诊断首轮已通过，结果单独记录如下；该诊断不替代 GPU 推理、性能、显存或两机闭环验收，也不改变 GPU wrapper 的 CUDA 要求。

在独占且空闲的服务上运行；脚本调用 `/reset`，会重置服务中的策略状态。默认 fixture 为明确标记的合成双相机图像和状态，仅用于协议与推理检查。每次验收使用新的输出子目录，脚本拒绝覆盖已有证据。

```bash
cd /opt/data/private/robouse
SMOL_CHECK=$(mktemp -d "$PWD/runs/smolvla-install-check.XXXXXXXX")
.cache/smolvla-3090/env/bin/python tools/ops/smoke_smolvla.py \
  --url http://127.0.0.1:8000 --out "$SMOL_CHECK/http-smoke" --iterations 20
```

- [ ] `/health`、首轮 `/reset` 和首次 `/act` 成功；返回 `actions` 形状为 `[10, 7]`，所有元素有限。
- [ ] 完成随后 20 次请求，chunk 计数递增；再次 reset 后首个 chunk 返回 `1`。
- [ ] 留存 `fixture.json`、`responses.jsonl`、`summary.json`，记录首次请求及后续请求的服务耗时、往返耗时 p50/p95，以及独立采集的峰值 GPU 显存。
- [ ] 停止并重新启动服务，确认离线缓存可加载；另建目录重复 HTTP 检查。

首次请求指该检查脚本首次发送的 `/act`，不保证服务此前完全没有预热。HTTP 检查通过仅表示服务可推理，不代表两机联通或机器人任务成功。客户端 `retries=1` 在当前 HTTP 实现中表示每次调用最多尝试一次，防止超时后重复推进有状态动作队列。

### 临时 CPU 诊断：首轮通过，独立重启复验未完成

2026-12-01 的 `cpu-1` 首轮诊断通过，使用同一固定 LeRobot 源码、SmolVLA/SmolVLM2 缓存和其余 baseline 参数：`n_action_steps=10`、seed `1000`、LIBERO 双相机映射不变。临时诊断入口单独设置 `policy.device=cpu`、`127.0.0.1:8001`、`OMP_NUM_THREADS=8`、`MKL_NUM_THREADS=8`、`CUDA_VISIBLE_DEVICES=''` 和 `HF_HUB_OFFLINE=1`。[CPU 诊断启动脚本](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/serve_cpu_diagnostic.sh)

| CPU 诊断记录 | 实测结果 |
|---|---|
| 离线缓存启动至 health 就绪 | `650.284 s`；包含本次共享 NFS 上首次导入及模型加载等待。[启动证据](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-1-startup.json) |
| 本脚本首次 `/act` 的服务耗时 | `9.217 s`；这是首次请求观测，不是 GPU 冷启动性能 |
| 后续 20 次 `/act` 的服务耗时 | p50 `3.7365 s`，p95 `4.07195 s` |
| 动作与状态检查 | 全部动作块为有限数值 `[10, 7]`；首次及后续请求 chunk 为 `1…21`；再次 reset 后返回 chunk `1` |

完整证据为 [summary.json](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-http-smoke/summary.json)、[逐次 HTTP 响应](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-http-smoke/responses.jsonl) 和 [合成观测 fixture](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-http-smoke/fixture.json)。本轮采用明确标记的 synthetic 双相机观测，25 次 HTTP 调用包含 health、两次 reset 和 22 次 act；没有连接机器人或执行仿真 episode，因此不构成机器人任务成功或远端闭环通过。

全新 `cpu-2` 进程按用户收束指令在加载阶段停止，离线重启复验未完成；停止前未就绪，也未执行第二轮 `/act`。临时服务及等待进程均已退出（退出码 `130`），当前没有运行中的 CPU 或 GPU 推理服务。上述首轮 CPU 结果不勾选本节 GPU 验收复选框，也不满足提交条件；本轮已停止测试并准备交接，仍等待 GPU 验证通过后再提交。

## 4. 远端 LIBERO 两题闭环（尚未执行）

**当前连接不可用。** 原 `ControlPersist=2h` 已过期，`/tmp/robouse-smolvla-ssh` 不存在，最新 BatchMode 登录返回 `Permission denied`。历史预检与转发成功只证明当时状态，不能作为当前连通性或闭环验收证据。[当前状态](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/remote-current-status.md)

- [x] 历史预检确认后端 `interactive41427`、共享仓库和专用解释器 `/home/miniconda3/robouse-envs/robouse-libero/bin/python`；只读检查导入、已有资产和相机声明，未渲染或执行 episode。当前连接已失效。[历史预检记录](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/remote-preflight.txt)
- [x] 历史上曾复用用户建立的 SSH ControlMaster 建立 `127.0.0.1:18000 → 本机 127.0.0.1:8000` 反向转发，并确认仅监听远端回环地址；该转发随 master 过期失效，当前不可用。
- [ ] 恢复已认证的 SSH 连接及 GPU 服务对应的反向转发。
- [ ] 从仿真主机验证 `http://127.0.0.1:18000/health`。
- [x] 在共享验收目录保存本次客户端覆盖文件，内容为 `{"timeout_s":120,"retries":1}`，通过 `ROBOUSE_VLA_POLICY_CONFIG` 指向它，不改已有 preset 或远端环境配置。
- [ ] 本机 smoke 后重启模型进程以恢复启动 seed=1000，然后保持同一模型进程，按顺序串行执行 `libero-spatial-0`、`libero-object-0`，各一次，不自动重跑失败 trial。`/reset` 不会重新设置随机种子。
- [ ] 分别记录服务错误、网络错误与任务失败；保存每个 trial 的 `result.json`、trial 配置、`agent/stdout.jsonl`、轨迹和录像。这里使用 `robouse run`，不生成 `run-many` 的 `run_log.jsonl`。报告两题各自 reward，不能用 HTTP 检查替代闭环结论。

远端接入地址仍为 `root@172.25.100.130`、SSH 端口 `25429`。以下是**后续恢复操作入口，尚未执行**：须先重新完成认证，再建立对应转发。仅对过期 socket 执行 `-O check` 或 `-O forward` 无法恢复认证。以下命令在推理本机执行；恢复认证及 GPU 服务就绪后，健康检查使用远端现有解释器，不创建或修改远端环境。

```bash
# 重新建立经过认证的 master；当前 BatchMode 认证失败，此步骤尚未完成。
ssh -M -S /tmp/robouse-smolvla-ssh -fNT \
  -o ControlPersist=2h -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
  -p 25429 root@172.25.100.130
ssh -S /tmp/robouse-smolvla-ssh -O check -p 25429 root@172.25.100.130

# GPU 服务恢复并就绪后，仅建立 GPU 验收转发。
ssh -S /tmp/robouse-smolvla-ssh -O forward \
  -R 127.0.0.1:18000:127.0.0.1:8000 -p 25429 root@172.25.100.130
ssh -T -S /tmp/robouse-smolvla-ssh -p 25429 root@172.25.100.130 \
  /home/miniconda3/robouse-envs/robouse-libero/bin/python - <<'PY'
import json
import urllib.request
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
with opener.open("http://127.0.0.1:18000/health", timeout=5) as response:
    print(json.dumps(json.load(response), indent=2))
PY
```

恢复后已有反向转发时不重复执行 `-O forward`。如需仅撤销恢复后的 GPU 转发，可在推理本机运行 `ssh -S /tmp/robouse-smolvla-ssh -O cancel -R 127.0.0.1:18000:127.0.0.1:8000 -p 25429 root@172.25.100.130`，保留届时有效的 ControlMaster。当前没有可取消的有效转发。

已分别准备 GPU 验收和 CPU 诊断 runner，均尚未执行。两个脚本只复用现有 `/home/miniconda3/robouse-envs/robouse-libero/bin/python`，按 `libero-spatial-0 → libero-object-0` 串行各运行一次，拒绝覆盖已有输出；环境变量仅作用于本次子进程，不安装、升级或修改远端环境。

| 用途 | 脚本 | 独立输出目录 | 远端服务 URL / 转发 |
|---|---|---|---|
| GPU 两题验收 | [run_remote_episodes.sh](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/run_remote_episodes.sh) | `remote-episodes/` | `http://127.0.0.1:18000` → 本机 `8000`；当前转发已失效 |
| CPU 两题诊断 | [run_cpu_remote_diagnostics.sh](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/run_cpu_remote_diagnostics.sh) | `cpu-remote-episodes/` | `http://127.0.0.1:18001` → 本机 `8001`；尚未建立转发 |

连接、GPU 服务和对应转发恢复后，在**已有仿真环境的远端仓库**执行 GPU runner：

```bash
cd /opt/data/private/robouse
bash runs/smolvla-deploy-20261130.4Y1tKrBm/run_remote_episodes.sh
```

CPU runner 仅作为后续诊断入口保留，须独立恢复 `18001 → 8001` 转发并确认 CPU 服务就绪后才可执行。它显式记录 `device=cpu`、`diagnostic_only=true`；CPU 两题即使成功，也不能替代 GPU 验收或触发提交。

通过两题联调后，再另立 LIBERO 40 题评测批次；跨 embodiment / 其他后端、训练、量化和吞吐优化不属于本轮部署验收。

## 5. 实际验收结果与宿主机阻断

**当前状态：固定锁安装、75 包依赖检查、服务导入和完整模型缓存已完成；GPU 服务启动失败，GPU 验收被宿主机故障阻断；SSH master 过期且认证失败，GPU 与 CPU 两题均未执行。** 没有重启共享宿主机，也没有修改驱动或远端实验环境。本机 `cpu-1` 首轮 HTTP 诊断已通过，`cpu-2` 按用户收束指令在加载阶段停止，离线重启复验未完成；CPU 结论仅覆盖合成观测的软件与协议链路。当前没有运行中的 GPU 或 CPU 推理服务，本轮已停止测试并准备交接。本次未创建 Git commit；CPU 验证成功也不提交，等待 GPU 验证通过后再提交。

首轮 GPU 启动在模型就绪之前退出。[宿主机内核证据](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/kernel-gpu-fault.txt) 记录 `Mon Nov 30 15:19:52 2026` 的故障：PCI `0000:1b:00.0` 先发生 Xid 79，随后日志列出的所有 GPU，包括本机 RTX 3090 对应的 `0000:b2:00.0`，均标记 `Node Reboot Required`；UVM 报告 `global fatal error 0x60`。直接驱动检查 `cuInit(0)` 返回 `999 / CUDA_ERROR_UNKNOWN`，打开 `/dev/nvidia-uvm` 返回 `EIO`。这将当前阻断定位到宿主机 CUDA/UVM 状态，不是已安装的 Python 包依赖问题；`nvidia-smi` 可读取设备信息也不能据此判定 CUDA 正常。完整排查见 [CUDA 故障诊断](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cuda-diagnosis.md)。

宿主机恢复后，先重新验证 UVM 设备访问、`cuInit(0)` 和 CUDA 张量运算，再按本记录执行 GPU 服务启动、HTTP 检查、离线重启及远端两题闭环。共享宿主机恢复操作尚未执行。

| 记录项 | 当前结果 |
|---|---|
| 本机安装与验收目录 | [runs/smolvla-deploy-20261130.4Y1tKrBm/](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/) |
| 源码 / 模型 SHA、锁文件摘要、安装清单 | 已保存 [源码与锁文件摘要](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/source-provenance.json)、[模型文件清单](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/models.json)、[安装包清单](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/installed-packages.json)；`uv.lock` SHA-256 为 `ada53504b54c6854b721bc13826f7085e77dc120f94d35c063d2f68a99fa7613` |
| 实际软件版本 | Python `3.12.13`；LeRobot `0.6.2`；PyTorch `2.11.0+cu128`；torchvision `0.26.0+cu128`；Transformers `5.5.4`；NumPy `2.2.6`。完整版本见 [deployment.json 的 runtime](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/deployment.json) |
| GPU / 驱动与 CUDA 运算 | RTX 3090（`0000:b2:00.0`）；驱动库 `570.172.08`；CUDA 初始化失败，未通过张量运算验收。`cu128` 为已安装构建版本，不代表 CUDA 已可运行 |
| 服务监听地址、启动日志与会话 | 目标 `127.0.0.1:8000`，tmux socket `robouse-smolvla` / 会话 `smolvla`；首轮启动未就绪，GPU 服务未运行。[server-1-startup.json](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/server-1-startup.json) · [server-1.log](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/server-1.log) |
| GPU HTTP actions / reset / 20 次请求 | 宿主机故障阻断，未验收 |
| GPU 首次及稳态耗时、峰值显存 | 未测量；没有 GPU 推理性能结果 |
| GPU 离线重启 | 未验收，待宿主机恢复后执行 |
| 临时 CPU 模型/协议诊断 | `cpu-1` 首轮通过：离线启动 `650.284 s`；首次 act `9.217 s`；20 次 warm 服务耗时 p50 `3.7365 s` / p95 `4.07195 s`；有限 `[10,7]`、chunk 连续及 reset 检查通过。[诊断汇总](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-http-smoke/summary.json)。不计为 GPU 或远端闭环验收 |
| CPU 独立离线重启 | `cpu-2` 按用户收束指令在加载阶段停止；未就绪、未执行第二轮 act，离线重启复验未完成；服务及等待进程退出码均为 `130` |
| 当前运行状态 / 交接 | 无运行中的 GPU 或 CPU 推理服务；已停止测试，后续见 [交接说明](2026-11-30-smolvla-handoff.md) |
| 远端主机、SSH 隧道 | 历史预检确认 `interactive41427` / `root@172.25.100.130:25429`；原 master 已过期、socket 不存在、BatchMode 认证失败；原 `18000 → 8000` 转发已失效，CPU `18001 → 8001` 转发未建立。[当前连接状态](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/remote-current-status.md) |
| 两题 reward、录像和运行目录 | GPU 两题与 CPU 两题均未执行；只准备了分开输出的 runner，无闭环结果 |
| Git 提交 | 本次未创建 commit；按用户要求等待 GPU 验证通过后再提交，CPU 成功不满足提交条件 |
