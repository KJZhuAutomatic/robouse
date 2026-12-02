#!/usr/bin/env python3
"""Build a compact, reproducible snapshot from RoboUse run metadata.

Usage: python3 extract_runs.py REPOSITORY OUTPUT.json
Reads only supported job/acceptance metadata. No trajectories, prompts, credentials,
endpoint URLs, error descriptions, machine identifiers, or model outputs are exported.
"""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

CN_TIME = timezone(timedelta(hours=8))
SUITES = {
    "adroit": "Adroit", "arc-style": "ARC-style", "capx": "CaP-X", "capx-libero": "CaP-X LIBERO",
    "dexjoco": "DexJoCo", "dmcontrol": "DM Control", "driving": "MetaDrive",
    "embodied-playground": "Embodied Playground", "gymrobotics": "Gymnasium-Robotics",
    "humanoidbench": "HumanoidBench", "kitchen": "Franka Kitchen", "libero": "LIBERO",
    "libero-90": "LIBERO-90", "libero-pro": "LIBERO-PRO", "libero-style": "LIBERO-style",
    "maniskill": "ManiSkill", "metaworld": "Meta-World", "myosuite": "MyoSuite",
    "rle-bench": "RLE-Bench", "robocasa": "RoboCasa", "robosuite": "robosuite",
    "tabletop": "Tabletop", "yam": "YAM"
}
CORE_SUITES = {"adroit", "arc-style", "gymrobotics", "kitchen", "libero-style", "metaworld", "robosuite", "tabletop"}
MODEL_NAMES = {
    "gpt-6.2-astra": ("bl-gpt-6.2-astra", "GPT-6.2 Astra"),
    "gpt-6-luna": ("bl-gpt-6-luna", "GPT-6 Luna"),
    "lerobot/smolvla_libero": ("bl-smolvla", "SmolVLA"),
    "allenai/MolmoAct2-LIBERO-LeRobot": ("bl-molmoact2", "MolmoAct2"),
    "lerobot/evo1_libero": ("bl-evo1", "EVO1"),
    "lerobot/pi0_libero": ("bl-pi0", "π₀"),
    "lerobot/vla_jepa_libero": ("bl-vla-jepa", "VLA-JEPA"),
    "oracle": ("bl-oracle", "Oracle"),
    "noop": ("bl-noop", "Noop"),
}


def load(path):
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def local_time(value):
    if isinstance(value, str):
        try:
            stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if stamp.tzinfo:
                return stamp.astimezone(CN_TIME)
        except ValueError:
            pass
    return None


def safe_label(value, default):
    return value if isinstance(value, str) and re.fullmatch(r"[\w./ +−-]{1,120}", value) else default


def make_id(source):
    return "run-" + hashlib.sha256(source.encode()).hexdigest()[:16]


def record(repo, source_file):
    path = source_file.relative_to(repo).as_posix()
    return {"id": make_id(path), "source": path, "evidence": [path], "fields": {}}


def seeds_count(spec):
    if not spec:
        return 1
    total = 0
    for part in str(spec).split(","):
        first, _, last = part.strip().partition("-")
        if not first.isdigit() or (last and (not last.isdigit() or int(last) < int(first))):
            return None
        total += int(last) - int(first) + 1 if last else 1
    return total or None


def job_files(root):
    for base, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".") and "__" not in d and d not in
                   {"_queue", "system-debs", "xdg", "workspace", "assets", "node_modules", "site-packages"}]
        if "job.json" in files:
            dirs.clear()
            yield Path(base) / "job.json"


def trial(path):
    result = load(path / "result.json")
    config = load(path / "config.json")
    episode = result.get("episode") or {}
    task = safe_label(result.get("task_name") or config.get("task") or path.name.split("__")[0], "未标注任务")
    model = safe_label(((result.get("agent_info") or {}).get("model_info") or {}).get("name") or config.get("model"), "")
    state = result.get("status", "completed")
    reward = ((result.get("verifier_result") or {}).get("rewards") or {}).get("reward")
    score = None
    if state == "cancelled":
        status = "已取消"
    elif result.get("exception_info") or state == "error":
        status = "运行异常"
    elif result and state == "completed" and episode.get("outcome") and type(reward) in (float, int) and math.isfinite(reward):
        score = reward
        status = "成功" if score >= 1 else "未成功"
    else:
        status = "待核验"
    return {
        "key": (task, config.get("seed", episode.get("seed")), config.get("epoch", 0)),
        "name": task, "score": score, "status": status, "model": model, "file": path,
        "started": local_time(result.get("started_at") or config.get("started_at")),
        "finished": local_time(result.get("finished_at")), "result_exists": bool(result), "config_exists": bool(config),
    }


def task_summary(repo, path, pool):
    with os.scandir(path) as entries:
        directories = sorted(Path(entry.path) for entry in entries if "__" in entry.name and entry.is_dir(follow_symlinks=False))
    all_attempts = list(pool.map(trial, directories))
    # This is the runner's resume identity. Prefer scored evidence when a failed attempt was retried.
    latest = {}
    for item in sorted(all_attempts, key=lambda a: (a["score"] is not None, a["result_exists"], str(a["finished"] or a["started"] or ""))):
        latest[item["key"]] = item
    tasks = []
    for key, item in sorted(latest.items(), key=lambda pair: tuple(str(x) for x in pair[0])):
        task = {"name": item["name"], "score": item["score"], "status": item["status"]}
        if key[1] is not None:
            task["seed"] = key[1]
        if key[2]:
            task["epoch"] = key[2]
        file = item["file"] / ("result.json" if item["result_exists"] else "config.json")
        if item["result_exists"] or item["config_exists"]:
            task["source"] = file.relative_to(repo).as_posix()
        tasks.append(task)
    return all_attempts, tasks


def env_for(suite):
    env = "robouse" if suite in CORE_SUITES else {
        "libero-90": "libero", "libero-pro": "libero", "driving": "metadrive", "rle-bench": "rlebench"
    }.get(suite, suite)
    return "env-" + env if suite in SUITES else ""


def log_only_counts(log, attempts):
    """Summarize unique attempts present only in the batch log, without exporting its text."""
    retained = {attempt["file"].name for attempt in attempts if attempt["result_exists"]}
    logged = set()
    no_step_errors = set()
    with log.open(encoding="utf-8") as stream:
        for line in stream:
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if not isinstance(row, dict):
                continue
            name = row.get("trial")
            if not isinstance(name, str) or not name or name in retained:
                continue
            logged.add(name)
            if row.get("exception") and row.get("steps") in (None, 0) and not row.get("outcome"):
                no_step_errors.add(name)
    return len(logged), len(no_step_errors)


def read_job(repo, metadata_path, pool, acceptance=False, remote=False):
    job = load(metadata_path)
    directory = metadata_path.parent / "trials" if acceptance else metadata_path.parent
    attempts, tasks = task_summary(repo, directory, pool)
    harness = safe_label(job.get("harness"), "")
    models = {i["model"] for i in attempts if i["model"]}
    model = models.pop() if len(models) == 1 else safe_label(job.get("model") or harness, "")
    if harness in ("oracle", "noop"):
        model = harness
    baseline_id, baseline_title = MODEL_NAMES.get(model, ("", model or harness or "未标注"))
    name = directory.name
    suite = re.sub(r"-\d+-(?:codex|vla)$", "", name.removeprefix("robouse-")).removesuffix("-codex")
    if acceptance or remote or name.startswith("smolvla-local-e2e-"):
        suite = "libero"
    elif "-install-check." in directory.parent.name:
        suite = directory.parent.name.split("-install-check.", 1)[0]
        if suite == "rlebench":
            suite = "rle-bench"
    suite_title = SUITES.get(suite, safe_label(suite, "未标注套件"))
    kind = "分组评测"
    title = f"{suite_title} · {baseline_title}"
    if acceptance:
        kind, title = "部署验收", f"{baseline_title} · LIBERO 双任务验收"
    elif remote:
        kind, title = "部署验收", f"{baseline_title} · 跨机双任务验收"
    elif name.startswith("smolvla-local-e2e-"):
        kind, title = "部署验收", f"{baseline_title} · 本机双任务验收"
    elif harness in ("oracle", "noop") or "-install-check." in directory.parent.name:
        kind, title = "环境自检", f"{suite_title} · {baseline_title} 自检"
        if name == "oracle-lavapipe":
            title += "（Lavapipe）"
    if acceptance:
        rollouts = job.get("rollouts") or []
        planned = len(rollouts)
    elif remote:
        planned = len(job.get("tasks") or [])
    else:
        n = seeds_count(job.get("seeds"))
        planned = job["tasks"] * max(1, job.get("epochs") or 1) * n if type(job.get("tasks")) is int and n else None
    scored = sum(t["score"] is not None for t in tasks)
    successes = sum(t["score"] is not None and t["score"] >= 1 for t in tasks)
    errors = sum(t["status"] in ("运行异常", "已取消") for t in tasks)
    completed = scored + errors
    if planned and scored >= planned:
        status = "已完成"
    elif errors and not scored and planned and errors >= planned:
        status = "异常"
    elif completed:
        status = "部分完成"
    else:
        status = "待核验"
    raw_results = sum(i["result_exists"] for i in attempts)
    dates = [t for t in (local_time(job.get("started_at")), *(i["started"] for i in attempts)) if t]
    date = min(dates).isoformat(timespec="seconds") if dates else ""
    rec = record(repo, metadata_path)
    rec.update(title=title, suite=suite_title, baselineId=baseline_id, environmentId=env_for(suite),
               date=date[:10], startedAt=date, status=status, kind=kind, planned=planned, completed=completed,
               scored=scored, successes=successes, errors=errors, attempts=raw_results, tasks=tasks)
    fields = rec["fields"]
    fields["模型或控制器"] = baseline_title
    if not acceptance and not remote and "tasks" in job:
        fields["任务数"] = str(job["tasks"])
        fields["种子"] = str(job.get("seeds") or "任务默认")
        fields["每任务轮数"] = str(job.get("epochs") or 1)
    fields["已评分回合"] = str(scored)
    fields["成功回合"] = str(successes)
    fields["成功率"] = f"{successes / scored:.1%}（{successes}/{scored}）" if scored else "无有效评分"
    fields["异常或取消回合"] = str(errors)
    if dates:
        fields["开始时间（上海）"] = min(dates).strftime("%Y-%m-%d %H:%M")
    if len(attempts) > len(tasks):
        fields["重复尝试"] = str(len(attempts) - len(tasks))
    raw_errors = sum(i["status"] in ("运行异常", "已取消") for i in attempts)
    if raw_errors:
        fields["异常或取消尝试（含重试前）"] = str(raw_errors)
    if acceptance:
        rec["designId"] = "design-vla-libero-acceptance"
        fields["验收协议"] = "通过" if job.get("ok") is True else "未通过" if job.get("ok") is False else "待核验"
    if planned and planned > completed:
        fields["尚无终态结果的回合"] = str(planned - completed)
    rec["summary"] = f"计划 {planned} 个回合，" if planned is not None else ""
    rec["summary"] += f"{scored} 个取得有效评分，{successes} 个任务回合成功。"
    if errors:
        rec["summary"] += f"另有 {errors} 个回合异常或取消。"
    if acceptance:
        rec["summary"] += f"部署验收协议{fields['验收协议']}。"
    log = directory / "run_log.jsonl"
    if log.is_file():
        rec["evidence"].append(log.relative_to(repo).as_posix())
        only_in_log, no_steps = log_only_counts(log, attempts)
        if only_in_log:
            fields["仅日志留存的尝试"] = str(only_in_log)
        if no_steps:
            fields["仅日志留存且无仿真步数的异常尝试"] = str(no_steps)
    return rec


def http_smoke(repo, summary):
    data = load(summary)
    rec = record(repo, summary)
    started = local_time(data.get("started_at"))
    stats = data.get("warm") or {}
    fields = {"测试范围": "固定观测 HTTP 推理与会话重置", "推理请求样本": str(len(data.get("samples") or []))}
    for label in ["p50", "p95"]:
        value = (stats.get("latency_s") or {}).get(label)
        if type(value) in (float, int):
            fields[f"热请求推理延迟 {label.upper()}"] = f"{value:.3f} s"
    rec.update(title="SmolVLA · CPU HTTP 推理检查", suite="HTTP", baselineId="bl-smolvla", environmentId="env-smolvla",
               date=started.date().isoformat() if started else "", startedAt=started.isoformat(timespec="seconds") if started else "",
               status="已完成" if data.get("ok") is True else "异常" if data.get("ok") is False else "待核验",
               kind="链路检查", planned=0, completed=0, successes=0, scored=0, errors=0, attempts=0, tasks=[], fields=fields,
               summary=f"固定观测下记录了 {fields['推理请求样本']} 次推理请求。该检查测量服务延迟与重置行为。")
    return rec


def bench_probe(repo, directory):
    sources = [directory / filename for filename in ("run.json", "launch.json", "server.log")
               if (directory / filename).is_file() and (directory / filename).stat().st_size]
    if not sources:
        return None
    model = directory.parent.name
    known_models = {"smolvla": "SmolVLA", "molmoact2": "MolmoAct2", "evo1": "EVO1"}
    if model not in known_models:
        return None
    labels = {"fastapi-cpu-bench": "CPU 服务压测", "fastapi-gpu-bench": "GPU 服务压测",
              "fastapi-gpu-native": "GPU 并发请求诊断", "fastapi-gpu-two-forward": "GPU 双请求推理诊断"}
    key = directory.name.split(".")[0]
    if key not in labels:
        return None
    rec = record(repo, sources[0])
    rec.update(title=f"{known_models[model]} · {labels[key]}", suite="HTTP", baselineId="bl-" + model, environmentId="env-" + model,
               date="", startedAt="", status="待核验", kind="链路检查", planned=0, completed=0, scored=0, successes=0,
               errors=0, attempts=0, tasks=[], fields={"运行依据": "本次运行目录中的启动日志或配置"},
               summary="目录保留了服务启动或探测记录，当前快照缺少完整的性能结论。")
    log = directory / "server.log"
    if log.is_file():
        # Record a diagnostic category only. Raw logs can include private endpoints.
        with log.open(errors="replace") as stream:
            log_head = stream.read(16384)
        if "robouse.workers.client.WorkerError:" in log_head:
            rec["status"] = "异常"
            rec["fields"]["诊断"] = "推理 worker 启动失败"
            rec["summary"] = "服务日志记录了推理 worker 启动错误，当前快照未见完整吞吐率测量结果。"
    rec["evidence"] = [s.relative_to(repo).as_posix() for s in sources]
    return rec


def extract(repo):
    runs = repo / "runs"
    if not runs.is_dir():
        raise ValueError(f"No runs directory in {repo}")
    with ThreadPoolExecutor(max_workers=12) as pool:
        records = [read_job(repo, path, pool) for path in sorted(job_files(runs))]
        for path in sorted(runs.glob("vla/*/deployment-*/acceptance-*/summary.json")):
            if (path.parent / "trials").is_dir():
                records.append(read_job(repo, path, pool, acceptance=True))
        for path in sorted(runs.glob("smolvla-deploy-*/remote-episodes/runner.json")):
            records.append(read_job(repo, path, pool, remote=True))
    records.extend(http_smoke(repo, path) for path in sorted(runs.glob("smolvla-deploy-*/cpu-http-smoke/summary.json")))
    for path in sorted(runs.glob("vla/*/fastapi-*")):
        probe = bench_probe(repo, path)
        if probe:
            records.append(probe)
    return sorted(records, key=lambda r: (r["startedAt"], r["title"]), reverse=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    entries = extract(args.repo.resolve())
    with NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent, delete=False) as output:
        json.dump(entries, output, ensure_ascii=False, separators=(",", ":"))
        output.write("\n")
        mode = args.output.stat().st_mode & 0o777 if args.output.exists() else 0o644
        os.fchmod(output.fileno(), mode)
    os.replace(output.name, args.output)
    print(f"{len(entries)} records, {sum(r['attempts'] for r in entries)} trial result files")
    print(dict(Counter(r["kind"] for r in entries)))
