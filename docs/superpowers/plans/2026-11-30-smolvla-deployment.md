# SmolVLA RTX 3090 验收记录

2026-12-01，提交 `b44adf9` 在 RTX 3090 上通过 GPU 推理和离线重启验收。远端 LIBERO 闭环已跑通，结束后 GPU 服务继续运行。[服务交接](2026-11-30-smolvla-handoff.md)

## 本机 GPU 推理

使用 PyTorch `2.11.0+cu128`、LeRobot `e0d50211ef236143ae867228662b7dfaba554f02` 和离线模型缓存。策略 `HuggingFaceVLA/smolvla_libero@6721902` 的 8 个文件及骨干 `HuggingFaceTB/SmolVLM2-500M-Instruct@4cde9d2` 的 14 个文件均通过 SHA-256 校验。

| 服务进程 | 启动至就绪 | 首次推理 | 20 次热请求 P50 / P95（服务端） | 采样峰值显存 |
|---|---:|---:|---:|---:|
| 首轮 | 742 秒 | 21.507 秒 | 0.533 / 0.650 秒 | 1591 MiB |
| 离线重启 | 295 秒 | 2.753 秒 | 0.509 / 0.564 秒 | 1591 MiB |

两轮均使用合成双相机输入，各返回 22 个形状为 `[10, 7]` 的有限数值动作块。每轮的块编号从 1 递增至 21，调用 `/reset` 后回到 1。本机验收汇总保存在 `runs/smolvla-gpu-b44adf9.4RqOChkQ/acceptance.json`。

远端实验目录为 `robouse-backend` 上的 `/opt/data/private/robouse/runs/smolvla-deploy-20261130.4Y1tKrBm/remote-episodes/`。
