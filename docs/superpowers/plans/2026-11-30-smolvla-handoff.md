# SmolVLA 重跑速查

**1. 推理机：确认 GPU 服务就绪。** 在仓库根目录执行。已有 tmux 会话时直接检查健康状态，首次加载可能需要数分钟。

```bash
smol_dir=runs/smolvla-libero-b44adf9.zdOVsslo
tmux -L robouse-smolvla has-session -t smolvla 2>/dev/null ||
  tmux -L robouse-smolvla new-session -d -s smolvla -c "$PWD" \
    "exec unshare -m --propagation private bash '$smol_dir/serve.sh' >> '$smol_dir/server.log' 2>&1"
curl --noproxy '*' -fsS --max-time 5 http://127.0.0.1:8000/health
```

**2. 推理机：确认 SSH 转发可用。** 主连接应显示 `Master running`。本机和远端的健康响应应指向同一模型，并返回 `ok=true`、`mode=libero`、`n_action_steps=10`。

```bash
ssh -O check robouse-backend || ssh -fN robouse-backend
ssh robouse-backend 'curl --noproxy "*" -fsS --max-time 5 http://127.0.0.1:18000/health'
```

**3. 仿真机：启动 LIBERO runner。** 用 `ssh robouse-backend` 登录后执行。沿用原 runner、仿真环境和客户端配置，每次在新的远端批次目录写入结果。

```bash
cd /opt/data/private/robouse
base=runs/smolvla-deploy-20261130.4Y1tKrBm
batch=$(mktemp -d runs/smolvla-deploy-XXXXXXXX) &&
  cp "$base/run_remote_episodes.sh" "$base/client-overrides.json" "$batch/" &&
  bash "$batch/run_remote_episodes.sh"
```

**收尾：** 检查 `$batch/remote-episodes/` 下各 trial 的 `result.json` 已生成，再从仿真机复查 `/health`，保留 GPU 服务和 SSH 转发。

**一句话汇报：** `重跑完成，远端目录 <批次目录>/remote-episodes/，GPU 服务在线。` 如中断，写明失败环节和报错。
