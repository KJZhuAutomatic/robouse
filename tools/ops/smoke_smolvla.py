#!/usr/bin/env python3
"""Check an existing SmolVLA HTTP endpoint; this is not a robot rollout or task-success evaluation.

Requires numpy and Pillow. The first /act is reported as cold (first request by this
script); whether the service itself was already warmed up is unknown. Run only
against an idle, exclusive server: /reset changes its shared policy state.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image

DEFAULT_MODEL_SUFFIX = "models--HuggingFaceVLA--smolvla_libero/snapshots/6721902bc4d61e50a3bfdb11dfb4cb626f05d102"


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()  # noqa: UP017 - also usable from older standalone client environments


def reject_constant(value: str):
    raise ValueError(f"non-finite JSON constant: {value}")


def read_json(text: str):
    return json.loads(text, parse_constant=reject_constant)


def save_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")


def png_b64(array: np.ndarray) -> str:
    stream = io.BytesIO()
    Image.fromarray(array.astype(np.uint8)).save(stream, format="PNG")
    return base64.b64encode(stream.getvalue()).decode("ascii")


def synthetic_fixture() -> dict:
    y, x = np.indices((256, 256))
    return {
        "_smoke_fixture": "synthetic",
        "task": "Pick up the object. Synthetic HTTP smoke input; not a robot episode.",
        "images": {
            "image": png_b64(np.stack((x, y, (x + y) // 2), axis=-1)),
            "image2": png_b64(np.stack((255 - y, ((x // 32 + y // 32) % 2) * 255, 255 - x), axis=-1)),
        },
        "state": {"eef_pos": [0.5, 0.0, 0.3], "eef_quat": [0.0, 0.0, 0.0, 1.0], "gripper_qpos": [0.04, -0.04]},
    }


def validate_fixture(fixture: dict) -> None:
    if not isinstance(fixture, dict) or not isinstance(fixture.get("task"), str) or not fixture["task"].strip():
        raise ValueError("fixture must be a request object with nonempty task text")
    for slot in ("image", "image2"):
        raw = base64.b64decode(fixture["images"][slot], validate=True)
        with Image.open(io.BytesIO(raw)) as img:
            if img.format != "PNG" or img.mode != "RGB":
                raise ValueError(f"images.{slot} must be a base64 RGB PNG")
            img.verify()
    for field, size in (("eef_pos", 3), ("eef_quat", 4), ("gripper_qpos", 2)):
        value = np.asarray(fixture["state"][field], dtype=np.float64)
        if value.shape != (size,) or not np.isfinite(value).all():
            raise ValueError(f"state.{field} must contain {size} finite numbers")
    if not np.isclose(np.linalg.norm(fixture["state"]["eef_quat"]), 1.0, atol=1e-3):
        raise ValueError("state.eef_quat must be a unit quaternion in xyzw order")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Endpoint:
    def __init__(self, url: str, log):
        self.url, self.log = url.rstrip("/"), log
        # Direct connection, one HTTP request, no redirects or automatic retries.
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def request(self, path: str, phase: str, body: dict | None = None) -> tuple[dict, float]:
        method = "GET" if body is None else "POST"
        record = {"at": utc_now(), "phase": phase, "method": method, "path": path}
        if body is not None:
            record["episode"] = body.get("episode")
        started = time.perf_counter()
        try:
            request = urllib.request.Request(
                self.url + path,
                data=None if body is None else json.dumps(body, allow_nan=False).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method=method,
            )
            with self.opener.open(request, timeout=120) as response:
                record["status"] = response.status
                raw = response.read()
            record["roundtrip_s"] = time.perf_counter() - started
            record["response_body"] = raw.decode("utf-8", errors="replace")
            result = read_json(record["response_body"])
            if record["status"] != 200 or not isinstance(result, dict):
                raise ValueError("expected HTTP 200 and a JSON object")
            return result, record["roundtrip_s"]
        except Exception as exc:
            if isinstance(exc, urllib.error.HTTPError):
                record["status"] = exc.code
                record["response_body"] = exc.read().decode("utf-8", errors="replace")
            record["error"] = f"{type(exc).__name__}: {exc}"
            raise
        finally:
            record.setdefault("roundtrip_s", time.perf_counter() - started)
            self.log.write(json.dumps(record, ensure_ascii=False, allow_nan=False) + "\n")
            self.log.flush()


def validate_act(response: dict, expected_chunk: int) -> float:
    actions = np.asarray(response.get("actions"), dtype=np.float64)
    if actions.shape != (10, 7) or not np.isfinite(actions).all():
        raise ValueError(f"expected finite actions [10,7], got shape {actions.shape}")
    chunk = response.get("chunk")
    if type(chunk) is not int or chunk != expected_chunk:
        raise ValueError(f"expected chunk={expected_chunk}, got {chunk!r}")
    latency = response.get("latency_s")
    if isinstance(latency, bool) or not isinstance(latency, (int, float)) or not math.isfinite(latency) or latency < 0:
        raise ValueError(f"invalid server latency_s: {latency!r}")
    return float(latency)


def timing_summary(samples: list[dict]) -> dict:
    result = {"samples": len(samples)}
    for key in ("latency_s", "roundtrip_s"):
        values = [sample[key] for sample in samples]
        result[key] = {
            "p50": float(np.percentile(values, 50)) if values else None,
            "p95": float(np.percentile(values, 95)) if values else None,
        }
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8000", help="Existing, idle SmolVLA HTTP server")
    parser.add_argument(
        "--out", type=Path, required=True, help="Evidence directory (existing evidence is never replaced)"
    )
    parser.add_argument("--iterations", type=int, default=20, help="Measured requests after the first warm-up request")
    parser.add_argument("--fixture", type=Path, help="Existing /act request JSON; default is explicitly synthetic")
    parser.add_argument(
        "--expected-model",
        help=f"Exact health.model value; default requires a path ending in {DEFAULT_MODEL_SUFFIX}",
    )
    args = parser.parse_args()
    if args.iterations < 1:
        parser.error("--iterations must be positive")
    if args.expected_model is not None and not args.expected_model:
        parser.error("--expected-model must not be empty")
    parsed = urllib.parse.urlsplit(args.url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.query or parsed.fragment:
        parser.error("--url must be an HTTP(S) endpoint without query or fragment")
    args.out.mkdir(parents=True, exist_ok=True)
    for name in ("fixture.json", "responses.jsonl", "summary.json"):
        if (args.out / name).exists():
            parser.error(f"refusing to replace existing evidence: {args.out / name}")

    summary = {
        "ok": False,
        "started_at": utc_now(),
        "url": args.url,
        "expected_model": args.expected_model if args.expected_model is not None else DEFAULT_MODEL_SUFFIX,
        "expected_model_match": "exact" if args.expected_model is not None else "path_suffix",
        "scope": "HTTP inference validation only; no robot rollout, task-success or remote-integration acceptance",
        "fixture_kind": "provided" if args.fixture else "synthetic",
        "fixture_source": str(args.fixture.resolve()) if args.fixture else None,
        "iterations_requested": args.iterations,
        "timeout_s": 120,
        "http_attempts_per_request": 1,
        "cold_definition": "First /act sent by this script; prior server warm-up is unknown",
        "samples": [],
    }
    phase = "fixture"
    exit_code = 1
    try:
        with (args.out / "responses.jsonl").open("x", encoding="utf-8") as log:
            if args.fixture:
                raw_fixture = args.fixture.read_text(encoding="utf-8")
                (args.out / "fixture.json").write_text(raw_fixture, encoding="utf-8")
                fixture = read_json(raw_fixture)
            else:
                fixture = synthetic_fixture()
            if isinstance(fixture, dict) and fixture.get("_smoke_fixture") == "synthetic":
                summary["fixture_kind"] = "synthetic"
            episode = "smolvla-http-smoke-" + uuid.uuid4().hex
            if isinstance(fixture, dict):
                fixture["episode"] = episode
            save_json(args.out / "fixture.json", fixture)
            validate_fixture(fixture)
            endpoint = Endpoint(args.url, log)

            phase = "health"
            health, _ = endpoint.request("/health", phase)
            if health.get("ok") is not True or health.get("n_action_steps") != 10 or health.get("mode") != "libero":
                raise ValueError(f"unexpected health: {health}")
            summary["health"] = {"ok": True, "n_action_steps": 10, "mode": "libero", "model": str(health.get("model"))}
            model = health.get("model")
            matches_model = isinstance(model, str) and (
                model == args.expected_model
                if args.expected_model is not None
                else model == DEFAULT_MODEL_SUFFIX or model.endswith("/" + DEFAULT_MODEL_SUFFIX)
            )
            if not matches_model:
                raise ValueError(
                    f"unexpected health.model: {model!r}; expected {summary['expected_model_match']} "
                    f"{summary['expected_model']!r}"
                )
            phase = "reset_before"
            response, _ = endpoint.request("/reset", phase, {"episode": episode})
            if response.get("ok") is not True:
                raise ValueError("initial reset did not return ok=true")

            for index in range(args.iterations + 1):
                phase = "cold" if index == 0 else "warm"
                response, elapsed = endpoint.request("/act", phase, fixture)
                latency = validate_act(response, index + 1)
                summary["samples"].append(
                    {"phase": phase, "chunk": index + 1, "latency_s": latency, "roundtrip_s": elapsed}
                )

            phase = "reset_after"
            response, _ = endpoint.request("/reset", phase, {"episode": episode})
            if response.get("ok") is not True:
                raise ValueError("second reset did not return ok=true")
            phase = "after_reset"
            response, elapsed = endpoint.request("/act", phase, fixture)
            latency = validate_act(response, 1)
            summary["samples"].append({"phase": phase, "chunk": 1, "latency_s": latency, "roundtrip_s": elapsed})
            summary["ok"] = True
            exit_code = 0
    except (Exception, KeyboardInterrupt) as exc:
        summary["error"] = {"phase": phase, "type": type(exc).__name__, "message": str(exc)}
        print(f"HTTP smoke failed during {phase}: {type(exc).__name__}: {exc}", file=sys.stderr)
    finally:
        summary["finished_at"] = utc_now()
        for sample_phase in ("cold", "warm", "after_reset"):
            summary[sample_phase] = timing_summary([s for s in summary["samples"] if s["phase"] == sample_phase])
        save_json(args.out / "summary.json", summary)
    print(
        f"{'PASS' if summary['ok'] else 'FAIL'}: {summary['fixture_kind']} HTTP smoke; evidence: {args.out.resolve()}"
    )
    print("This result does not establish robot task success or remote closed-loop acceptance.")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
