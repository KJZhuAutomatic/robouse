# VLA policies (`vla` harness)

`--harness vla --model PRESET` drives an episode with a vision-language-action policy served elsewhere (usually on a GPU). The client (`src/robouse/harnesses/vla/client.py`, standard library + numpy) is copied into the trial workspace and reaches the robot only through `robo`, like every harness; it speaks each policy server's own wire protocol, so the servers run unmodified.

```bash
export ROBOUSE_VLA_URL=ws://gpu-box:8000          # the policy server
robouse run --task libero-10-0 --harness vla --model openpi/pi05_libero --out runs/pi05
robouse run --task real-so101-reach --harness vla --model gr00t/so101 --out runs/gr00t   # ROBOUSE_VLA_URL=tcp://gpu-box:5555
```

## Wire protocols

| Wire | Servers | Transport and messages |
|---|---|---|
| `openpi` | openpi `serve_policy.py` (pi0, pi0-FAST, pi0.5) | websocket; msgpack with openpi's numpy convention; server metadata first, then one observation dict per request, reply `{"actions": [H, D]}` |
| `xpolicylab` | XPolicyLab policy servers (pi0/pi0.5, GR00T, OpenVLA-OFT, RDT-1B, SmolVLA, ACT, Diffusion Policy, ...) | websocket; msgpack + msgpack-numpy envelope (`hello`, `reset`, `infer`, `trial_end`), Observation Data Format v1.0, reply a list of per-step action dicts |
| `openvla` | OpenVLA `vla-scripts/deploy.py` | HTTP POST `/act`, json-numpy `{"image", "instruction", "unnorm_key"}`, reply one action |
| `gr00t` | Isaac GR00T N1.6/N1.7 `run_gr00t_server.py` | ZeroMQ REQ/REP, msgpack + msgpack-numpy, `{"endpoint": "get_action", "data": {"observation": ...}}`, reply `[{key: [B, H, D]}, info]` |
| `http-json` | Robo Use's MolmoAct2 server and `src/robouse/harnesses/vla/lerobot_server.py` (any LeRobot policy: SmolVLA, pi0, pi0.5, ACT, diffusion, MolmoAct2; LIBERO pipeline or joint-state robots) | HTTP JSON: `/reset`, `/act` with base64 PNG images and state, reply `{"actions": [[...]]}` |

## Presets

`src/robouse/harnesses/vla/presets.json` fixes, per policy, the wire, the observation template (dotted keys filled from a camera, state fields, the instruction or a constant, with resizing, padding and flips), the action mapping onto the task's action vector (selection, sign, scale, gripper conventions such as OpenVLA's, relative-to-state) and the chunk controller. Shipped: `openpi/pi05_libero`, `openpi/pi0_libero`, `lerobot/pi0_libero`, `lerobot/pi0fast_libero`, `lerobot/groot_n1.7_libero`, `lerobot/evo1_libero`, `lerobot/vla_jepa_libero`, `openvla/openvla-7b-libero`, `molmoact2/libero`, `lerobot/smolvla_libero`, `lerobot/pi05_libero`, `gr00t/so101`, `xpolicylab/metal-joint`, `xpolicylab/so101-joint`, and `*/generic` presets to fill in. Override any field with `ROBOUSE_VLA_POLICY_CONFIG=overrides.json`. State sources are dotted field names, `{"const": [...]}`, or `{"field": name, "scale": s, "fn": "quat_to_axis_angle" | "width_to_fingers"}` for robots that report a quantity in another form. `per_backend: {backend: {...}}` in an override applies top-level keys only on that simulator, so one job can span suites.

## Chunk execution and checks

- Controllers: open loop (`replan: K` executes the first K actions of each chunk), ACT/ALOHA temporal ensembling (`mode: ensemble`, weights exp(-m * age)), exponential smoothing (`smooth: alpha`).
- Compatibility check before anything moves: the preset's backends, the policy's action dimension against the task's (unless mapped), and the policy's control mode against the embodiment's action groups. A mismatch ends the episode with `give_up` and the reason, at 0 steps.
- A VLA never says done: the client claims `done` when the budget is about to run out or, with `stop.still_steps`, when the commanded action has settled.
- Every inference is one JSON line in `agent/stdout.jsonl` (chunk shape, executed actions, round-trip and server timing), converted to the trial's ATIF trajectory.

## Real checkpoints on a GPU

Each policy ran behind its own unmodified server on a Daytona H100 or RTX PRO 6000. The Robo Use runner, simulator and harness ran on the Mac and reached the server through an SSH tunnel (`ssh -N -L 18000:127.0.0.1:8000 <token>@ssh.app.daytona.io`); the preview proxy dropped long websocket sessions. One episode per task, initial states from the LIBERO demonstrations (see [LIBERO](suites/libero.md)).

| Preset | Checkpoint (licence) | Robo Use LIBERO, 40 tasks | Spatial / Object / Goal / Long | Published |
|---|---|---|---|---|
| `openpi/pi05_libero` | openpi `pi05_libero` (Gemma terms) | 38/40 | 10 / 9 / 9 / 10 | 96.85% (openpi) |
| `lerobot/groot_n1.7_libero` | `nvidia/gr00t17-lerobot-libero_*-640`, one per suite (Apache-2.0) | 38/40 | 10 / 10 / 9 / 9 | 96.5% (LeRobot) |
| `openpi/pi0_libero` | openpi `pi0_libero` (Gemma terms) | 36/40 | 9 / 9 / 9 / 9 | 94.15% (openpi) |
| `lerobot/evo1_libero` | `zuoxingdong/evo1_libero` (Qwen licence for the language part) | 40/40 | 10 / 10 / 10 / 10 | 96.65% (LeRobot) |
| `lerobot/vla_jepa_libero` | `lerobot/VLA-JEPA-LIBERO` (Apache-2.0) | 38/40 | 9 / 10 / 9 / 10 | 96.5% (LeRobot) |
| `lerobot/pi05_libero` | `lerobot/pi05_libero_finetuned_v044` (Gemma terms; gated PaliGemma tokenizer) | 37/40 | 10 / 10 / 8 / 9 | 97.5% (LeRobot) |
| `lerobot/pi0fast_libero` | `lerobot/pi0fast-libero` (Gemma terms; gated PaliGemma tokenizer) | 32/39 | 8 / 8 / 10 / 6 | 82.5% (LeRobot) |
| `lerobot/pi0_libero` | `lerobot/pi0_libero_finetuned_v044` (Gemma terms; gated PaliGemma tokenizer) | 30/40 | 6 / 10 / 7 / 7 | none for this checkpoint |
| `lerobot/smolvla_libero` | `HuggingFaceVLA/smolvla_libero` (Apache-2.0), `n_action_steps=10` | 26/40 | 5 / 10 / 8 / 3 | none for this checkpoint |

LeRobot's pi0-FAST has 39 scored trials: one ended when the Mac running the simulator ran out of disk, and was not rerun. The LeRobot ports ran with `--policy.n_action_steps=10` (pi0-FAST: `--policy.max_action_tokens=256 --policy.gradient_checkpointing=false`), with `HF_TOKEN` set on the server for the tokenizer. Published figures use LIBERO's held-out initial states and 50 episodes per task; the 95% interval on 38/40 is roughly 83-99%. Jobs: `runs/final-libero-vla-*`.

Cross-checks with the upstream evaluators, one episode per task on LIBERO's own initial states:
- GR00T N1.7, `lerobot-eval` with the same four checkpoints: 37/40 (9 / 10 / 9 / 9). The failed tasks differ from the Robo Use run's.
- pi0.5, openpi's `examples/libero/main.py` against the same server: libero_spatial 10/10.
- LeRobot's pi0.5 port, `lerobot-eval --policy.n_action_steps=10`: libero_spatial 10/10, libero_10 10/10 (Robo Use: 10/10 and 9/10).

Zero-shot probe (not trained on these tasks): 5 LIBERO-90 tasks, 4 robosuite Panda tasks and 3 Meta-World tasks (`runs/final-zeroshot-vla-*`, mapping in `per_backend` overrides: robosuite shares LIBERO's cameras, state from `hand_quat` and `gripper_open`; Meta-World fills both image slots with its one camera and maps LIBERO's (dx, dy) to (-dy, dx)). pi0.5 solved 1/12 (robosuite Lift, 73 steps); GR00T N1.7 (libero_10 checkpoint) 0/12. Every other trial ran out its step budget.

Serving, as run:

```bash
# openpi (checkpoints from the public gs://openpi-assets bucket; the tokenizer comes from Google's public big_vision bucket)
XLA_PYTHON_CLIENT_MEM_FRACTION=0.4 .venv/bin/python scripts/serve_policy.py --port 8000 \
  policy:checkpoint --policy.config=pi05_libero --policy.dir=/root/ckpt/pi05_libero
# any LeRobot policy (LeRobot e0d50211), e.g. GR00T N1.7 for one suite
MUJOCO_GL=egl .venv/bin/python lerobot_server.py --port 8000 -- --policy.path=/root/ckpt/gr00t17-libero_spatial \
  --policy.device=cuda --env.type=libero --env.task=libero_spatial \
  --env.camera_name_mapping='{"agentview_image":"image","robot0_eye_in_hand_image":"wrist_image"}' --seed=1000
# on the Mac, from the repo
ROBOUSE_VLA_URL=ws://127.0.0.1:18000 MUJOCO_GL=cgl PYTHONPATH=src .venv/bin/python -m robouse.cli run-many \
  --tasks tasks --task-list libero40.txt --harness vla --model openpi/pi05_libero --out runs/final-libero-vla-pi05 --concurrency 4
```

GR00T N1.7 loads its backbone weights from the checkpoint and its processor files from `nvidia/Cosmos-Reason2-2B` (gated; needs `HF_TOKEN`). The checkpoints' `base_model_path` names the trainer's cache, so it is pointed at a local copy of `nvidia/GR00T-N1.7-3B`. The 40-task run above used processor files copied from `Qwen/Qwen3-VL-2B-Instruct`, which are byte-identical to Cosmos-Reason2-2B's; 8 of its tasks (libero-spatial-0/3/6/9, libero-10-0/3/6/9) rerun with NVIDIA's official processor: 8/8, the same as before (`runs/_vla_evidence/groot-cosmos-*`).

Not run: openpi `pi0_fast_libero` (failed its first LIBERO task on Robo Use and 0 of 7 in openpi's own evaluator on the same server; the remaining trials hit server timeouts, so no result is published); X-VLA (`lerobot/xvla-libero` needs LIBERO's absolute-pose control mode, Robo Use's tasks use the standard delta controller); LaWAM (`jialei02/lawam-libero-sft-lerobot`: the server hung on `/act` with the GPU idle); ACT and Diffusion (their gym-aloha and PushT tasks are not hosted); WALL-OSS, EO-1, FLUX 3 Action, Multitask DiT (no public checkpoint for a hosted benchmark); LingBot-VA and FastWAM (LIBERO checkpoints, not run within the GPU budget).

## LeRobot π0 on a local RTX 3090

The `lerobot/pi0_libero` preset uses LeRobot `e0d50211` with the `pi` extra and the LIBERO checkpoint at `45dcc8fc`. The launcher uses the checkpoint's bfloat16 precision, disables training-time gradient checkpointing and compilation, and executes ten actions from each predicted 50-step chunk. [Official π0 checkpoint](https://huggingface.co/lerobot/pi0_libero_finetuned_v044/tree/45dcc8fc0e02601c8ccf0554fbd1d26a55070c1f)

To prepare a fresh cache, run these commands from the repository root with `uv` on your path. The preparation script builds the fast tokenizer from Google Research's public SentencePiece file and verifies all five tokenizer assets against `google/paligemma-3b-pt-224@35e4f464`. It adds a local `config.json` so Transformers 5 can select the PaliGemma tokenizer offline. [Google Research tokenizer](https://google-research.github.io/big_vision/big_vision/configs/proj/paligemma/)

```bash
pi0_root="$PWD/.cache/pi0-3090"
mkdir -p "$pi0_root"
git clone https://github.com/huggingface/lerobot.git "$pi0_root/lerobot"
git -C "$pi0_root/lerobot" checkout --detach e0d50211ef236143ae867228662b7dfaba554f02
UV_PROJECT_ENVIRONMENT="$pi0_root/env" uv sync --project "$pi0_root/lerobot" \
  --python 3.12 --locked --extra pi --no-default-groups
HF_HOME="$pi0_root/huggingface" "$pi0_root/env/bin/hf" download lerobot/pi0_libero_finetuned_v044 \
  --revision 45dcc8fc0e02601c8ccf0554fbd1d26a55070c1f
uv run --script tools/setup/prepare_pi0_tokenizer.py --out "$pi0_root/paligemma-tokenizer"
```

To start the prepared service offline, use a dedicated tmux session. The default endpoint is `127.0.0.1:8000` on GPU 0. Set `PI0_PORT`, `CUDA_VISIBLE_DEVICES` or `PI0_ROOT` to select a different port, GPU or prepared cache.

```bash
mkdir -p runs/vla/pi0
tmux -L robouse-pi0 has-session -t pi0 2>/dev/null ||
  tmux -L robouse-pi0 new-session -d -s pi0 -c "$PWD" \
    'exec tools/ops/serve_pi0.sh >> runs/vla/pi0/server.log 2>&1'
until curl --noproxy '*' --max-time 5 -fs http://127.0.0.1:8000/health; do
  tmux -L robouse-pi0 has-session -t pi0 2>/dev/null || { tail -30 runs/vla/pi0/server.log; break; }
  sleep 5
done
```

Check that the current startup log contains `All keys loaded successfully!` and that `/health` identifies the pinned snapshot, `mode=libero` and `n_action_steps=10`. The following command runs one simulator episode using the installed LIBERO environment on this host.

```bash
PATH="/home/miniconda3/robouse-envs/robouse-libero/bin:$PWD/.cache/molmoact2-3090/bubblewrap/root/usr/bin:$PATH" \
  MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa LIBERO_CONFIG_PATH=/root/.libero ROBOUSE_SANDBOX=1 \
  no_proxy=127.0.0.1,localhost ROBOUSE_VLA_URL=http://127.0.0.1:8000 robouse run --engine local \
  --task libero-spatial-1 --harness vla --model lerobot/pi0_libero --out runs/vla/pi0/trials
```

Stop the service with `tmux -L robouse-pi0 kill-session -t pi0`.

On 2026-12-01 the RTX 3090 loaded all π0 checkpoint keys offline. A recorded LIBERO observation produced finite 10 × 7 action chunks. Server latency was 28.628 s on the first request and 0.311 s on the second. After reset, the next chunk was numbered 1 and took 0.304 s. Two local bubblewrap trials ran through the `vla` harness. `libero-spatial-1` succeeded in 111 steps with reward 1. `libero-object-0` ended after 279 steps with reward 0. The HTTP responses, verifier results and traces are under `runs/vla/pi0/deployment-20261201/acceptance-gk34n0au/`.

## EVO1 on a local RTX 3090

Run the following from the repository root with the prepared LeRobot environment and offline Hugging Face cache under `.cache/evo1-3090/`. The environment uses LeRobot `e0d50211` and its locked `evo1` dependencies. The launcher uses `zuoxingdong/evo1_libero@515921f4` and `OpenGVLab/InternVL3-1B-hf@014c0583`. It listens on `127.0.0.1:8000` and defaults to GPU 0. Check that the selected GPU and port are free before starting it.

```bash
mkdir -p runs/vla/evo1
tmux -L robouse-evo1 has-session -t evo1 2>/dev/null ||
  tmux -L robouse-evo1 new-session -d -s evo1 -c "$PWD" \
    'exec tools/ops/serve_evo1.sh >> runs/vla/evo1/server.log 2>&1'
curl --noproxy '*' -fsS --retry 180 --retry-connrefused --retry-delay 5 http://127.0.0.1:8000/health
```

Once the weights are loaded, `/health` reports the policy snapshot, `mode=libero` and `n_action_steps=10`. Each chunk contains ten seven-dimensional actions. The launcher uses bfloat16 mixed precision, eager attention and the checkpoint's binary gripper mapping at zero. [EVO1 checkpoint settings](https://huggingface.co/zuoxingdong/evo1_libero/blob/515921f4a2c1d3f3ad523721eafa26fdf2af315b/README.md)

On this host, run a simulator episode with the installed LIBERO runner, bubblewrap and software rendering.

```bash
PATH="/home/miniconda3/robouse-envs/robouse-libero/bin:$PWD/.cache/molmoact2-3090/bubblewrap/root/usr/bin:$PATH" \
  MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa LIBERO_CONFIG_PATH=/root/.libero ROBOUSE_SANDBOX=1 \
  no_proxy=127.0.0.1,localhost ROBOUSE_VLA_URL=http://127.0.0.1:8000 robouse run --engine local \
  --task libero-spatial-1 --harness vla --model lerobot/evo1_libero --out runs/vla/evo1/trials
```

To stop this service, run `tmux -L robouse-evo1 kill-session -t evo1`.

On 2026-12-01 the local server returned finite 10 × 7 action chunks for recorded LIBERO observations. The sandboxed `vla` harness solved `libero-spatial-1` in 102 steps and `libero-object-0` in 140 steps. Both verifiers awarded reward 1. The HTTP responses and trial records are under `runs/vla/evo1/deployment-20261201/acceptance-hf2vp0m7/`.

## VLA-JEPA on a local RTX 3090

From the repository root, use the prepared environment under `.cache/vla-jepa-3090/env`. It uses LeRobot `e0d50211` and the `vla_jepa` dependencies from its `uv.lock`. The launcher loads the LIBERO policy, Qwen3-VL backbone and V-JEPA2 encoder from pinned local snapshots under `.cache/vla-jepa-3090/huggingface` with Hugging Face offline. It defaults to GPU 0 and `127.0.0.1:8000`. Use `CUDA_VISIBLE_DEVICES` and `VLA_JEPA_PORT` to select another GPU and port. [LIBERO checkpoint settings](https://huggingface.co/lerobot/VLA-JEPA-LIBERO/blob/735d9f692981e286ade093b5046627eda876e5d0/config.json)

```bash
mkdir -p runs/vla/vla-jepa
tmux -L robouse-vla-jepa has-session -t vla-jepa 2>/dev/null ||
  tmux -L robouse-vla-jepa new-session -d -s vla-jepa -c "$PWD" \
    'exec tools/ops/serve_vla_jepa.sh >> runs/vla/vla-jepa/server.log 2>&1'
curl --noproxy '*' -fsS --retry 180 --retry-connrefused --retry-delay 5 http://127.0.0.1:8000/health
```

Check that `/health` names the `VLA-JEPA-LIBERO` snapshot at `735d9f69` and reports `mode=libero` and `n_action_steps=7`. The preset sends the agent and wrist camera images and applies the seven actions in each chunk. On this host, run one LIBERO episode with the installed simulator and software rendering.

```bash
PATH="/home/miniconda3/robouse-envs/robouse-libero/bin:$PWD/.cache/molmoact2-3090/bubblewrap/root/usr/bin:$PATH" \
  MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa LIBERO_CONFIG_PATH=/root/.libero ROBOUSE_SANDBOX=1 \
  no_proxy=127.0.0.1,localhost ROBOUSE_VLA_URL=http://127.0.0.1:8000 robouse run --engine local \
  --task libero-spatial-1 --harness vla --model lerobot/vla_jepa_libero --out runs/vla/vla-jepa/trials
```

To stop the service, run `tmux -L robouse-vla-jepa kill-session -t vla-jepa`.

At this revision the loader reports five extra checkpoint keys. Four belong to unused video-predictor layers. The fifth is Qwen's tied input embedding, whose saved tensor is byte-identical to the language-model head. The loader reported zero missing keys.

On 2026-12-01, a recorded LIBERO observation produced finite 7 × 7 actions before and after reset. The local sandboxed harness solved `libero-spatial-1` in 102 steps and `libero-object-0` in 127 steps. Both verifiers awarded reward 1. The HTTP responses, trial traces and scores are under `runs/vla/vla-jepa/deployment-20261201/acceptance-do133o6r/`.

## What was tested

- `tools/ops/vla_dogfood.sh`: mock policy servers built on the upstream libraries (msgpack, msgpack-numpy, websockets, pyzmq, json-numpy; `tests/vla_mock_servers.py`) on every wire, end to end through the sandboxed harness: openpi, OpenVLA and http-json replay a LIBERO demonstration through the wire and solve `libero-10-0`; XPolicyLab solves `real-metal-reach` and GR00T solves `real-so101-reach` on the hardware-in-the-loop mock. 5/5. The observations the servers received had the expected keys, shapes and dtypes (e.g. openpi `observation/image uint8[224, 224, 3]`, GR00T `video.front uint8[1, 1, 224, 224, 3]`).
- An incompatible pairing (`gr00t/so101` on the 7-joint Metal arm) is rejected at 0 steps.
- `tests/test_vla.py`: codecs, PNG round trip, resizing, gripper mapping, controllers, compatibility check, presets.
- A real model on CPU: SmolVLA-LIBERO (`HuggingFaceVLA/smolvla_libero`, Apache-2.0) behind `lerobot_server.py` in a LeRobot 0.6.1 virtualenv (`--policy.device=cpu --policy.n_action_steps=10`), preset `lerobot/smolvla_libero`: 2 of 5 LIBERO tasks solved (libero-spatial-0, libero-object-0; `runs/smolvla-cpu`).
- GPU-served checkpoints: above. Not tested: OpenVLA, MolmoAct2 through this client, XPolicyLab policies, GR00T on a real SO-101.
