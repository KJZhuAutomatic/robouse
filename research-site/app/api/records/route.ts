import { env } from "cloudflare:workers";
import runs from "../../../data/runs.json";
import inventory from "../../../data/inventory.json";
const seedJson = { runs, ...inventory };

export const dynamic = "force-dynamic";
type Collection = keyof typeof seedJson;
type Entry = { id: string; title: string; [key: string]: unknown };
type Records = Record<Collection, Entry[]>;
type Stored = {
  id: string;
  collection: Collection;
  version: number;
  body: string;
};
const seed = seedJson as unknown as Records;
const collections = Object.keys(seed) as Collection[];
const links = {
  baselineId: "baselines",
  environmentId: "environments",
  ideaId: "ideas",
  designId: "designs",
} as const;
const integers = [
  "planned",
  "completed",
  "scored",
  "successes",
  "errors",
] as const;
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const fail = (message: string, status = 400) =>
  json({ error: message }, status);
const blocked = new Set(["__proto__", "prototype", "constructor"]);
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
function overlay(base: Entry | undefined, row: Stored): Entry {
  const patch = JSON.parse(row.body);
  const entry = {
    ...base,
    ...patch,
    id: row.id,
    version: row.version,
    imported: !!base,
  };
  if (base && isObject(patch.fields)) {
    const original = isObject(base.fields) ? base.fields : {};
    entry.fields = Object.fromEntries(
      Object.entries({ ...original, ...patch.fields }).filter(
        ([, v]) => v !== null,
      ),
    );
  }
  return entry;
}

export async function GET() {
  if (!env.DB) return fail("研究数据库未连接。", 503);
  const { results } = await env.DB.prepare(
    "SELECT id, collection, version, body FROM research_records ORDER BY id",
  ).all<Stored>();
  const data = {} as Records;
  for (const type of collections) {
    const edits = new Map(
      results
        .filter((row) => row.collection === type)
        .map((row) => [row.id, row]),
    );
    data[type] = seed[type].map((base) => {
      const row = edits.get(base.id);
      edits.delete(base.id);
      return row ? overlay(base, row) : { ...base, version: 0, imported: true };
    });
    for (const row of edits.values()) data[type].push(overlay(undefined, row));
  }
  return json(data);
}

export async function PUT(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return fail("请求来源无效。", 403);
  if (!request.headers.get("content-type")?.includes("application/json"))
    return fail("请选择 JSON 格式。", 415);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 65000)
    return fail("记录过长，请精简备注或证据路径。", 413);
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return fail("记录格式有误。");
  }
  if (!isObject(input)) return fail("记录格式有误。");
  const { collection, id, version, changes } = input;
  if (
    !collections.includes(collection as Collection) ||
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_.:-]{1,180}$/.test(id) ||
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !isObject(changes)
  )
    return fail("记录标识或版本无效。");
  const type = collection as Collection;
  const db = env.DB;
  if (!db) return fail("研究数据库未连接。", 503);
  const base = seed[type].find((row) => row.id === id);
  const saved = await db
    .prepare(
      "SELECT id, collection, version, body FROM research_records WHERE id=?",
    )
    .bind(id)
    .first<Stored>();
  if (saved && saved.collection !== type) return fail("记录类别不匹配。", 409);
  if ((saved?.version ?? 0) !== version)
    return fail("记录已更新，请关闭编辑窗口并刷新后重试。", 409);
  if (!base && !saved && !/^rec-[0-9a-f-]{36}$/.test(id))
    return fail("新建记录标识无效。");
  const body = saved ? JSON.parse(saved.body) : {};
  for (const [key, value] of Object.entries(changes)) {
    if (
      ["title", "status", "kind", "suite", "date", "summary", "notes"].includes(
        key,
      )
    ) {
      const limit = ["summary", "notes"].includes(key) ? 6500 : 240;
      if (typeof value !== "string" || value.length > limit)
        return fail("文本字段格式或长度有误。");
      if (key === "date" && value && !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return fail("请选择有效日期。");
      body[key] = value.trim();
    } else if (Object.hasOwn(links, key)) {
      if (typeof value !== "string" || value.length > 180)
        return fail("无效的关联。");
      if (value) {
        const target = links[key as keyof typeof links];
        if (
          value === id ||
          (!seed[target].some((row) => row.id === value) &&
            !(await db
              .prepare(
                "SELECT id FROM research_records WHERE id=? AND collection=?",
              )
              .bind(value, target)
              .first()))
        )
          return fail("关联的记录不存在。");
      }
      body[key] = value;
    } else if (key === "archived" && typeof value === "boolean") {
      body[key] = value;
    } else if (key === "fields") {
      if (
        !isObject(value) ||
        Object.keys(value).length > 60 ||
        Object.entries(value).some(
          ([k, v]) =>
            blocked.has(k) ||
            !k.trim() ||
            k.length > 100 ||
            typeof v !== "string" ||
            v.length > 5000,
        )
      )
        return fail("扩展字段格式有误。");
      if (base && isObject(base.fields)) {
        const original = base.fields;
        const keys = new Set([...Object.keys(original), ...Object.keys(value)]);
        body.fields = Object.fromEntries(
          [...keys]
            .filter((k) => original[k] !== value[k])
            .map((k) => [k, value[k] ?? null]),
        );
        if (!Object.keys(body.fields).length) delete body.fields;
      } else {
        body.fields = value;
      }
    } else if (key === "evidence" && !base) {
      if (
        !Array.isArray(value) ||
        value.length > 50 ||
        value.some((v) => typeof v !== "string" || v.length > 1000)
      )
        return fail("证据路径过长。");
      body.evidence = value;
    } else if (
      (integers as readonly string[]).includes(key) &&
      type === "runs" &&
      !base
    ) {
      if (
        value !== null &&
        (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
      )
        return fail("任务数须为非负整数。");
      body[key] = value;
    } else return fail("字段无法保存。");
  }
  if (base) {
    // Keep unchanged imported values live when the machine snapshot is refreshed.
    for (const k of Object.keys(body)) {
      if (
        k !== "fields" &&
        (body[k] === base[k] || (body[k] === "" && base[k] == null))
      )
        delete body[k];
    }
  }
  const candidate = { ...base, ...body };
  if (!candidate.title?.trim() || !candidate.status?.trim())
    return fail("请填写标题和状态。");
  if (!base && type === "runs") {
    for (const [a, b] of [
      ["completed", "planned"],
      ["scored", "completed"],
      ["successes", "scored"],
      ["errors", "completed"],
    ]) {
      if (
        candidate[a] != null &&
        candidate[b] != null &&
        candidate[a] > candidate[b]
      )
        return fail("请核对计划、完成、评分与成功数量。");
    }
  }
  const next = version + 1,
    payload = JSON.stringify(body);
  const op = saved
    ? db
        .prepare(
          "UPDATE research_records SET body=?, version=? WHERE id=? AND version=?",
        )
        .bind(payload, next, id, version)
    : db
        .prepare(
          "INSERT OR IGNORE INTO research_records(id,collection,version,body) VALUES(?,?,?,?)",
        )
        .bind(id, type, next, payload);
  const result = await op.run();
  if (result.meta.changes !== 1)
    return fail("保存时发生并发修改，请刷新后重试。", 409);
  return json(
    overlay(base, { id, collection: type, version: next, body: payload }),
  );
}
