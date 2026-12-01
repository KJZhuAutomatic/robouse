# SmolVLA 部署交接

交接时间：2026-12-01。用户要求收束执行、准备交接；**不提交代码，等待 GPU 验证通过后再处理提交**。当前已停止本次临时 CPU 服务和 GPU 监控，没有运行中的 SmolVLA 推理服务。

## 当前结论

| 项目 | 状态 |
|---|---|
| 作者固定源码、原始依赖锁、模型缓存 | 已安装并核验；75 个包兼容性检查、服务导入通过 |
| 本机 CPU HTTP 推理 | 通过：首请求 + 20 次连续请求 + reset 后请求，共 22 个有效动作块；每块 `[10,7]`，值有限，chunk 计数和 reset 正常 |
| CPU 实测耗时 | 首请求 9.217 秒；20 次后续请求的服务耗时 P50 3.7365 秒、P95 4.07195 秒；首次启动 650.284 秒 |
| CPU 离线重启复验 | 第二个进程在加载阶段按用户指令停止，未完成复验；第一轮本身已使用离线缓存 |
| RTX 3090 推理 | 未通过。宿主机 UVM 全局致命错误，内核明确要求节点重启；GPU 模型尚未加载 |
| 远端 LIBERO 两题 | 未执行。历史环境预检成功，但原 2 小时 SSH ControlMaster 已过期 |
| Git | 所有本次改动均未提交；未改远端环境；未重启宿主机或重载驱动 |

CPU 输入为合成双相机图像，仅证明模型与 HTTP 推理链路可用，不代表机器人任务成功，也不替代 GPU 验收。共享 NFS 的首次导入较慢，启动器的健康等待上限已设为 900 秒；HTTP 请求仍为 120 秒、单次尝试。

## 工作区和版本

- 仓库：`/opt/data/private/robouse`。本次保留了另一 agent 的提交 `14a46b7c3307751d86b60754ebab602d05e48b6b`。
- 推理环境：`/opt/data/private/robouse/.cache/smolvla-3090/env/bin/python`。
- LeRobot：`e0d50211ef236143ae867228662b7dfaba554f02`，保留作者原始 `uv.lock`；uv `0.11.30`、Python `3.12.13`、PyTorch `2.11.0+cu128`。
- 策略：`HuggingFaceVLA/smolvla_libero@6721902bc4d61e50a3bfdb11dfb4cb626f05d102`。
- 骨干：`HuggingFaceTB/SmolVLM2-500M-Instruct@4cde9d208e19519c36917aa170fffc7e381aa0ad`。
- GPU 入口仍严格要求 CUDA，`127.0.0.1:8000`、`n_action_steps=10`、启动 seed `1000`、episode 并发 `1`；不自动回退 CPU。
- 唯一已有源码文件修改是 `src/robouse/harnesses/vla/lerobot_server.py` 的可选 `--host`，保留原默认监听值与模型逻辑。新增安装、缓存、下载恢复、服务和 smoke 脚本见部署记录。

## 恢复顺序

1. 先由宿主机侧恢复 GPU/UVM。故障发生在本次服务启动前：`cuInit(0)=999`，打开 UVM 设备返回 `EIO`；内核记录 `uvm encountered global fatal error 0x60, requiring os reboot to recover`，本卡也标记 `Node Reboot Required`。不要通过改 Python 依赖、重装模型或修改远端环境处理这个故障。
2. GPU 恢复后，在有 NVIDIA 设备访问权限的本机终端启动下列服务。入口会先检查 CUDA 驱动、实际张量运算，再离线加载模型；不必重新安装或下载已核验缓存。

```bash
cd /opt/data/private/robouse
SMOL_DEPLOY=/opt/data/private/robouse/runs/smolvla-deploy-20261130.4Y1tKrBm
SMOL_TAG=gpu-recovery-$(date -u +%Y%m%d-%H%M%S)
.cache/smolvla-3090/env/bin/python "$SMOL_DEPLOY/start_server.py" "$SMOL_TAG"
.cache/smolvla-3090/env/bin/python tools/ops/smoke_smolvla.py \
  --url http://127.0.0.1:8000 --out "$SMOL_DEPLOY/$SMOL_TAG-http" --iterations 20
```

3. 记录 GPU 显存与延迟；停止专用 `tmux -L robouse-smolvla` 的 `smolvla` 会话后，用新标签离线重启并再次验证。既有失败日志不要覆盖。详细启停命令见[部署记录](2026-11-30-smolvla-deployment.md)。
4. 恢复 SSH ControlMaster 和 `127.0.0.1:18000 → 本机 127.0.0.1:8000` 反向转发，验证远端 health。连接参数仍为 `root@172.25.100.130:25429`、ControlPath `/tmp/robouse-smolvla-ssh`；目前 socket 不存在，不能假定历史转发还有效。
5. 本机 smoke 结束后，再重启 GPU 服务以恢复启动 seed `1000`。保持该服务独占，执行准备好的远端 runner；顺序为 spatial-0、object-0，各一次，无 trial 重试。`/reset` 不会重新设置随机种子。

```bash
ssh -S /tmp/robouse-smolvla-ssh -o BatchMode=yes -p 25429 root@172.25.100.130 \
  'bash /opt/data/private/robouse/runs/smolvla-deploy-20261130.4Y1tKrBm/run_remote_episodes.sh'
```

远端必须复用 `/home/miniconda3/robouse-envs/robouse-libero/bin/python`；runner 仅设置本次子进程变量并写新实验制品，不安装、升级或修改环境。检查各题 `result.json`、轨迹与录像，分别报告任务失败和基础设施错误。CPU 专用 runner 已另外准备，但没有执行，不与 GPU 输出混用。本轮不自动扩展到 40 题评测。

## 证据入口

- [完整部署记录](2026-11-30-smolvla-deployment.md)
- [部署清单与当前状态](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/deployment.json)
- [CPU 首轮汇总](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-http-smoke/summary.json) · [原始 HTTP 响应](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cpu-http-smoke/responses.jsonl)
- [CUDA 故障诊断](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/cuda-diagnosis.md) · [内核原始证据](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/kernel-gpu-fault.txt)
- [远端当前连接状态](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/remote-current-status.md) · [原有环境预检](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/remote-preflight.txt)
- [源码和脚本摘要](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/source-provenance.json) · [安装清单](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/installed-packages.json) · [模型清单](../../../runs/smolvla-deploy-20261130.4Y1tKrBm/models.json)

已有 VLA 测试为 `8 passed`；新增脚本的 lint、语法及 smoke 校验已通过。GPU 修复后仍须实际执行上面的 GPU 和两题联调，不能据 CPU 结果直接声明整体部署验收完成或提交代码。
