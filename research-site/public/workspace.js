(() => {
  "use strict";
  const ui = window.ResearchUI;
  const schema = {
    runs: {
      label: "实验记录",
      single: "实验",
      en: "Experiment runs",
      subtitle: "查看评测、链路检查与部署验收的结果和原始证据。",
      statuses: ["已计划", "运行中", "已完成", "部分完成", "异常", "待核验"],
      fields: ["执行配置", "结果解读"],
      links: ["designId", "baselineId", "environmentId"],
    },
    environments: {
      label: "环境目录",
      single: "环境",
      en: "Environment registry",
      subtitle: "核对本机的运行环境、依赖版本和部署证据。",
      statuses: ["待部署", "部署中", "已部署", "待核验"],
      fields: ["类型", "解释器", "关键依赖", "硬件", "验证方式"],
      links: [],
    },
    baselines: {
      label: "基线方法",
      single: "基线",
      en: "Baseline registry",
      subtitle: "管理策略、对照方法、模型版本和接入环境。",
      statuses: ["待接入", "接入中", "已验证", "待复查"],
      fields: ["类型", "检查点", "模型修订", "执行接口", "验收范围"],
      links: ["environmentId"],
    },
    ideas: {
      label: "研究想法",
      single: "研究想法",
      en: "Research ideas",
      subtitle: "记录可检验的假设，并追踪它们关联的实验设计。",
      statuses: ["待验证", "论证中", "验证中", "已验证", "已搁置"],
      fields: ["假设", "动机", "证据缺口", "下一步"],
      links: ["baselineId"],
    },
    designs: {
      label: "实验设计",
      single: "实验设计",
      en: "Experiment designs",
      subtitle: "在执行前明确对照条件、评测指标和判定标准。",
      statuses: ["草案", "待执行", "执行中", "已执行", "已搁置"],
      fields: ["研究问题", "对照条件", "自变量", "任务", "指标", "判定标准"],
      links: ["ideaId", "baselineId", "environmentId"],
    },
  };
  const relation = {
    baselineId: "baselines",
    environmentId: "environments",
    ideaId: "ideas",
    designId: "designs",
  };
  const metrics = {
    planned: "计划单位",
    completed: "已结束",
    scored: "已评分",
    successes: "成功",
    errors: "异常",
  };
  const types = Object.keys(schema);
  const data = Object.fromEntries(types.map((t) => [t, []]));
  const h = (s = "") =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const pick = (t, id) => data[t]?.find((r) => r.id === id);
  const active = (t) => data[t].filter((r) => !r.archived);
  const display = (x) =>
    x === null || x === undefined || x === "" ? "—" : String(x);
  const today = () =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  const byDate = (a, b) =>
    String(b.startedAt || b.date || "").localeCompare(
      String(a.startedAt || a.date || ""),
    ) || a.title.localeCompare(b.title, "zh-CN");
  const searchText = (r) =>
    [
      r.title,
      r.summary,
      r.status,
      r.suite,
      r.kind,
      ...Object.values(r.fields || {}),
      ...Object.keys(relation).map(
        (k) => r[k] && pick(relation[k], r[k])?.title,
      ),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  const pill = (s) =>
    ui.pill ? ui.pill(s) : '<span class="status-pill">' + h(s) + "</span>";
  const filters = {};
  const defaultFilters = () => ({
    query: "",
    status: "",
    kind: "",
    baseline: "",
    archive: "active",
    page: 1,
  });
  let page = "overview",
    modal = null,
    returnFocus = null;
  const dialogRoot = document.getElementById("dialogs");
  function notify(msg) {
    const area = document.getElementById("announcements");
    area.innerHTML = '<span class="toast">' + h(msg) + "</span>";
    setTimeout(() => {
      if (area.textContent === msg) area.textContent = "";
    }, 3200);
  }
  const openAttrs = (t, r) =>
    'data-type="' + h(t) + '" data-open="' + h(r.id) + '"';
  const opt = (v, selected, label = v) =>
    '<option value="' +
    h(v) +
    '"' +
    (v === selected ? " selected" : "") +
    ">" +
    h(label) +
    "</option>";
  const unique = (arr) => [...new Set(arr.filter(Boolean))];
  function render() {
    const hash = location.hash.slice(1).split("/")[0];
    page = Object.hasOwn(schema, hash) ? hash : "overview";
    const s = schema[page];
    const view = Object.fromEntries(types.map((t) => [t, active(t)]));
    const counts = Object.fromEntries(types.map((t) => [t, view[t].length]));
    ui.renderShell({
      page,
      title: s?.label || "研究总览",
      subtitle: s?.subtitle || "追踪实验运行、基线验证与研究进展。",
      counts,
    });
    if (page === "overview") ui.renderOverview(view);
    else library();
  }
  function library() {
    const s = schema[page],
      f = (filters[page] ||= defaultFilters());
    const all = data[page];
    const choices = unique(all.map((r) => r.status));
    const kinds = unique(all.map((r) => r.kind || r.fields?.["类型"]));
    document.getElementById("content").innerHTML =
      '<section class="panel library"><div class="lib-tools"><label class="local-search"><span aria-hidden="true">⌕</span><input type="search" id="filter-query" aria-label="筛选当前目录" placeholder="搜索' +
      h(s.label) +
      '" value="' +
      h(f.query) +
      '"></label><select aria-label="筛选状态" data-filter="status">' +
      opt("", f.status, "全部状态") +
      choices.map((k) => opt(k, f.status)).join("") +
      "</select>" +
      (kinds.length > 1
        ? '<select aria-label="筛选类型" data-filter="kind">' +
          opt("", f.kind, "全部类型") +
          kinds.map((k) => opt(k, f.kind)).join("") +
          "</select>"
        : "") +
      (page === "runs"
        ? '<select aria-label="筛选基线" data-filter="baseline">' +
          opt("", f.baseline, "全部基线") +
          data.baselines.map((r) => opt(r.id, f.baseline, r.title)).join("") +
          "</select>"
        : "") +
      '<select data-filter="archive" aria-label="筛选归档状态">' +
      opt("active", f.archive, "当前记录") +
      opt("archived", f.archive, "已归档") +
      opt("all", f.archive, "含归档") +
      '</select></div><div id="library-list"></div></section>';
    list();
  }
  function list() {
    const f = filters[page],
      isRuns = page === "runs";
    const entries = data[page]
      .filter(
        (r) =>
          (f.archive === "all" ||
            !!r.archived === (f.archive === "archived")) &&
          (!f.status || f.status === r.status) &&
          (!f.kind || (r.kind || r.fields?.["类型"]) === f.kind) &&
          (!f.baseline || r.baselineId === f.baseline) &&
          searchText(r).includes(f.query.trim().toLowerCase()),
      )
      .sort(
        isRuns ? byDate : (a, b) => a.title.localeCompare(b.title, "zh-CN"),
      );
    const perPage = 12,
      pages = Math.max(1, Math.ceil(entries.length / perPage));
    f.page = Math.max(1, Math.min(pages, f.page));
    const rows = entries.slice((f.page - 1) * perPage, f.page * perPage);
    const html = rows.length
      ? isRuns
        ? '<div class="ledger-scroll"><table class="ledger"><thead><tr><th>实验名称</th><th>运行类型</th><th>结果状态</th><th>成功 / 已评分</th><th>日期</th></tr></thead><tbody>' +
          rows
            .map(
              (r) =>
                '<tr><td><button class="title-link" ' +
                openAttrs(page, r) +
                ">" +
                h(r.title) +
                "</button><small>" +
                h(
                  [r.suite, pick("baselines", r.baselineId)?.title]
                    .filter(Boolean)
                    .join(" · "),
                ) +
                "</small></td><td>" +
                h(display(r.kind)) +
                "</td><td>" +
                pill(r.status) +
                '</td><td class="mono">' +
                (r.scored != null && r.scored > 0 && r.successes != null
                  ? h(r.successes) + " / " + h(r.scored)
                  : "—") +
                '</td><td class="mono">' +
                h(display(r.date)) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : '<div class="catalog-grid">' +
          rows
            .map(
              (r) =>
                '<button class="catalog-card" ' +
                openAttrs(page, r) +
                '><div class="catalog-top"><span>' +
                h(r.fields?.["类型"] || schema[page].single) +
                "</span>" +
                pill(r.status) +
                "</div><strong>" +
                h(r.title) +
                "</strong><p>" +
                h(r.summary || "暂无摘要") +
                "</p><small>" +
                h(
                  (r.evidence?.length || 0) +
                    " 项证据 · " +
                    connections(page, r).length +
                    " 条关联",
                ) +
                "</small></button>",
            )
            .join("") +
          "</div>"
      : '<div class="empty-state"><h2>没有符合条件的记录</h2><p>调整筛选条件，或新建一条' +
        h(schema[page].single) +
        '。</p><button class="btn btn-secondary" data-action="reset">重置筛选</button></div>';
    document.getElementById("library-list").innerHTML =
      html +
      '<div class="pagination"><span>' +
      entries.length +
      " 条记录 · 第 " +
      f.page +
      " / " +
      pages +
      ' 页</span><div><button data-step="-1" aria-label="上一页" ' +
      (f.page <= 1 ? "disabled" : "") +
      '>上一页</button><button data-step="1" aria-label="下一页" ' +
      (f.page >= pages ? "disabled" : "") +
      ">下一页</button></div></div>";
  }
  function connections(type, r) {
    const found = [];
    for (const [key, target] of Object.entries(relation)) {
      const to = pick(target, r[key]);
      if (to) found.push({ type: target, row: to });
    }
    for (const other of types)
      for (const row of data[other]) {
        if (
          Object.entries(relation).some(
            ([key, target]) => target === type && row[key] === r.id,
          )
        )
          found.push({ type: other, row });
      }
    return found.filter(
      (v, i, a) =>
        a.findIndex((w) => v.row.id === w.row.id && v.type === w.type) === i,
    );
  }
  function close() {
    modal = null;
    const dlg = dialogRoot.querySelector("dialog");
    if (dlg?.open) dlg.close();
    dialogRoot.replaceChildren();
    document.body.classList.remove("dialog-showing");
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }
  function show(content, cls, info) {
    if (!modal) returnFocus = document.activeElement;
    modal = info;
    dialogRoot.innerHTML =
      '<dialog class="record-dialog ' +
      cls +
      '" aria-labelledby="dlg-title"><div class="dialog-surface">' +
      content +
      "</div></dialog>";
    const dlg = dialogRoot.firstElementChild;
    document.body.classList.add("dialog-showing");
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      close();
    });
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) {
        const b = dlg.getBoundingClientRect();
        if (
          e.clientX < b.left ||
          e.clientX > b.right ||
          e.clientY < b.top ||
          e.clientY > b.bottom
        )
          close();
      }
    });
    dlg.showModal();
  }
  const dismiss =
    '<button type="button" class="dismiss" aria-label="关闭" data-action="close">×</button>';
  const section = (name, body) =>
    '<section class="detail-section"><h3>' +
    h(name) +
    "</h3>" +
    body +
    "</section>";
  function showRecord(type, id) {
    const r = pick(type, id);
    if (!r) return;
    const links = connections(type, r);
    const fields = Object.entries(r.fields || {}).filter(
      ([, v]) => v != null && v !== "",
    );
    const facts = [
      r.archived ? "已归档" : null,
      r.kind,
      r.suite,
      r.date,
    ].filter(Boolean);
    const nums = Object.entries(metrics).filter(([k]) => r[k] != null);
    const tasks = r.tasks || [];
    const detail =
      '<div class="dialog-head"><div><div class="eyebrow">' +
      h(schema[type].label) +
      '</div><h2 id="dlg-title">' +
      h(r.title) +
      "</h2></div>" +
      dismiss +
      '</div><div class="detail-body"><div class="record-meta">' +
      pill(r.status) +
      facts.map((v) => "<span>" + h(v) + "</span>").join("") +
      "</div>" +
      (r.summary ? '<p class="detail-summary">' + h(r.summary) + "</p>" : "") +
      (nums.length
        ? section(
            "运行统计",
            '<div class="record-metrics">' +
              nums
                .map(
                  ([k, v]) =>
                    "<div><strong>" +
                    h(r[k]) +
                    "</strong><small>" +
                    h(v) +
                    "</small></div>",
                )
                .join("") +
              "</div>",
          )
        : "") +
      (fields.length
        ? section(
            "记录信息",
            '<dl class="facts">' +
              fields
                .map(
                  ([k, v]) =>
                    "<div><dt>" +
                    h(k) +
                    "</dt><dd>" +
                    h(display(v)) +
                    "</dd></div>",
                )
                .join("") +
              "</dl>",
          )
        : "") +
      (tasks.length
        ? '<details class="detail-section tasks"><summary>逐任务结果 <span>' +
          tasks.length +
          '</span></summary><div class="task-table"><table><thead><tr><th>任务 / 单位</th><th>状态</th><th>得分</th></tr></thead><tbody>' +
          tasks
            .map(
              (t) =>
                "<tr><td>" +
                (t.source
                  ? '<details class="task-source"><summary>' +
                    h(t.name || t.title || t.id) +
                    "</summary><code>" +
                    h(t.source) +
                    "</code></details>"
                  : h(t.name || t.title || t.id)) +
                (t.seed != null
                  ? "<small>seed " + h(t.seed) + "</small>"
                  : "") +
                (t.epoch != null
                  ? "<small>epoch " + h(t.epoch) + "</small>"
                  : "") +
                "</td><td>" +
                h(display(t.status)) +
                '</td><td class="mono">' +
                h(display(t.score)) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div></details>"
        : "") +
      (links.length
        ? section(
            "关联记录",
            '<div class="related-list">' +
              links
                .map(
                  ({ type: t, row }) =>
                    "<button " +
                    openAttrs(t, row) +
                    "><small>" +
                    h(schema[t].single) +
                    "</small><span>" +
                    h(row.title) +
                    "</span></button>",
                )
                .join("") +
              "</div>",
          )
        : "") +
      (r.evidence?.length
        ? section(
            "证据路径",
            '<ul class="evidence">' +
              r.evidence
                .map((path) => "<li><code>" + h(path) + "</code></li>")
                .join("") +
              "</ul>",
          )
        : "") +
      (r.notes
        ? section("研究备注", '<p class="multiline">' + h(r.notes) + "</p>")
        : "") +
      '</div><div class="dialog-foot"><button class="btn btn-secondary" data-action="archive">' +
      (r.archived ? "恢复记录" : "归档记录") +
      "</button><div>" +
      (type === "ideas"
        ? '<button class="btn btn-secondary" data-action="derive">创建设计</button>'
        : type === "designs"
          ? '<button class="btn btn-secondary" data-action="derive">登记实验</button>'
          : "") +
      '<button class="btn btn-primary" data-action="edit">编辑记录</button></div></div><p class="dialog-error" role="alert"></p>';
    show(detail, "detail", { mode: "detail", type, id });
  }
  const label = (title, control, full = false) =>
    '<label class="form-group' +
    (full ? " full" : "") +
    '"><span>' +
    h(title) +
    "</span>" +
    control +
    "</label>";
  const input = (name, v, attrs = "") =>
    '<input name="' + h(name) + '" value="' + h(v) + '" ' + attrs + ">";
  const textarea = (name, v, attrs = "") =>
    '<textarea name="' + h(name) + '" ' + attrs + ">" + h(v) + "</textarea>";
  function form(type, record = null, initial = {}) {
    const s = schema[type],
      r = record || { fields: {}, ...initial };
    const statuses = unique([
      r.status,
      ...s.statuses,
      ...data[type].map((i) => i.status),
    ]);
    const fieldNames = unique([...Object.keys(r.fields || {}), ...s.fields]);
    const choices = types.map((t) => opt(t, type, schema[t].label)).join("");
    const links = s.links
      .map((k) => {
        const target = relation[k];
        const opts = data[target].filter((v) => !v.archived || v.id === r[k]);
        return label(
          "关联" + schema[target].single,
          '<select name="' +
            k +
            '">' +
            opt("", r[k], "暂不关联") +
            opts.map((v) => opt(v.id, r[k], v.title)).join("") +
            "</select>",
        );
      })
      .join("");
    const specialized = fieldNames
      .map((k) =>
        label(
          k,
          textarea(
            "field:" + k,
            r.fields?.[k] || "",
            'rows="2" maxlength="5000"',
          ),
          true,
        ),
      )
      .join("");
    const nums =
      type === "runs" && !r.imported
        ? Object.entries(metrics)
            .map(([k, v]) =>
              label(v, input(k, r[k] ?? "", 'type="number" min="0" step="1"')),
            )
            .join("")
        : "";
    const content =
      '<form id="record-form"><div class="dialog-head"><div><div class="eyebrow">研究工作台</div><h2 id="dlg-title">' +
      (record ? "编辑" : "新建") +
      h(s.single) +
      "</h2></div>" +
      dismiss +
      '</div><div class="form-body"><div class="form-grid">' +
      (!record
        ? label("记录类别", '<select id="record-type">' + choices + "</select>")
        : "") +
      label(
        "状态",
        '<select name="status">' +
          statuses.map((v) => opt(v, r.status || s.statuses[0])).join("") +
          "</select>",
      ) +
      label(
        "名称",
        input(
          "title",
          r.title,
          'required maxlength="240" placeholder="输入记录名称"',
        ),
        true,
      ) +
      label(
        "摘要",
        textarea("summary", r.summary, 'rows="3" maxlength="6500"'),
        true,
      ) +
      (type === "runs"
        ? label("日期", input("date", r.date || (record ? "" : today()), 'type="date"')) +
          label(
            "运行类型",
            input(
              "kind",
              r.kind || "分组评测",
              'maxlength="240" list="run-kinds"',
            ) +
              '<datalist id="run-kinds">' +
              unique(data.runs.map((v) => v.kind))
                .map((k) => opt(k, ""))
                .join("") +
              "</datalist>",
          ) +
          label("任务套件", input("suite", r.suite, 'maxlength="240"'), true)
        : "") +
      links +
      '</div><details class="form-section" ' +
      (record ? "" : "open") +
      "><summary>" +
      h(type === "runs" ? "运行配置与指标" : "详细信息") +
      '</summary><div class="form-grid">' +
      nums +
      specialized +
      "</div></details>" +
      (!r.imported
        ? label(
            "证据路径（每行一条）",
            textarea("evidence", (r.evidence || []).join("\n"), 'rows="2"'),
            true,
          )
        : "") +
      label(
        "研究备注",
        textarea("notes", r.notes, 'rows="3" maxlength="6500"'),
        true,
      ) +
      '</div><div class="dialog-foot"><p class="dialog-error" role="alert"></p><div><button type="button" class="btn btn-secondary" data-action="close">取消</button><button class="btn btn-primary" type="submit">保存记录</button></div></div></form>';
    show(content, "editor", {
      mode: "form",
      type,
      id: record?.id,
      newId: record ? null : "rec-" + crypto.randomUUID(),
      initial,
      version: record?.version || 0,
    });
  }
  async function save(type, id, version, changes) {
    const reply = await fetch("/api/records", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ collection: type, id, version, changes }),
    });
    const res = await reply.json();
    if (!reply.ok) throw Error(res.error || "保存失败，请稍后重试。");
    const i = data[type].findIndex((r) => r.id === id);
    if (i === -1) data[type].push(res);
    else data[type][i] = res;
    render();
    return res;
  }
  async function submit(event) {
    if (event.target.id !== "record-form") return;
    event.preventDefault();
    const { type, id, newId, version } = modal,
      f = event.target,
      changes = { fields: {} };
    for (const [k, v] of new FormData(f)) {
      if (k.startsWith("field:")) {
        if (v.trim()) changes.fields[k.slice(6)] = v.trim();
      } else if (k === "evidence")
        changes.evidence = v
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
      else if (Object.hasOwn(metrics, k))
        changes[k] = v === "" ? null : Number(v);
      else changes[k] = v.trim();
    }
    const previous = pick(type, id);
    if (previous) {
      for (const key of Object.keys(changes)) {
        const value = changes[key],
          old = previous[key];
        if (
          (key === "fields" &&
            Object.keys(value).length === Object.keys(old || {}).length &&
            Object.entries(value).every(([k, v]) => old[k] === v)) ||
          (key === "evidence" &&
            JSON.stringify(value) === JSON.stringify(old || [])) ||
          (key !== "fields" &&
            (value === old ||
              (old == null && (value === "" || value === null))))
        )
          delete changes[key];
      }
    }
    const btn = f.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      await save(type, id || newId, version, changes);
      showRecord(type, id || newId);
      notify("记录已保存");
    } catch (err) {
      f.querySelector(".dialog-error").textContent = err.message;
      btn.disabled = false;
    }
  }
  function search() {
    const html =
      '<div class="dialog-head"><div><div class="eyebrow">研究工作台</div><h2 id="dlg-title">全站搜索</h2></div>' +
      dismiss +
      '</div><div class="search-body"><input id="global-query" type="search" autofocus aria-label="搜索所有研究记录" placeholder="搜索实验、基线、环境或研究问题"><div id="search-results"></div></div>';
    show(html, "global-search", { mode: "search" });
    searchResults("");
    document.getElementById("global-query").focus();
  }
  function searchResults(q) {
    const query = q.trim().toLowerCase(),
      root = document.getElementById("search-results");
    if (!query) {
      root.innerHTML = '<p class="search-hint">输入名称、套件或关键词。</p>';
      return;
    }
    const matches = types.flatMap((t) =>
      active(t)
        .filter((r) => searchText(r).includes(query))
        .map((r) => ({ t, r })),
    );
    root.innerHTML =
      '<p class="search-hint">' +
      (matches.length
        ? "找到 " +
          matches.length +
          " 条记录" +
          (matches.length > 50 ? "，显示前 50 条" : "")
        : "没有找到匹配记录") +
      '</p><div class="related-list">' +
      matches
        .slice(0, 50)
        .map(
          ({ t, r }) =>
            "<button " +
            openAttrs(t, r) +
            "><small>" +
            h(schema[t].single) +
            "</small><span>" +
            h(r.title) +
            "</span></button>",
        )
        .join("") +
      "</div>";
  }
  document.addEventListener("input", (e) => {
    if (e.target.id === "global-query") searchResults(e.target.value);
    if (e.target.id === "filter-query") {
      filters[page].query = e.target.value;
      filters[page].page = 1;
      list();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "record-type") {
      form(e.target.value);
      return;
    }
    const key = e.target.dataset.filter;
    if (key) {
      filters[page][key] = e.target.value;
      filters[page].page = 1;
      list();
    }
  });
  document.addEventListener("submit", submit);
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("button,a");
    if (!el) return;
    if (el.dataset.open) {
      showRecord(el.dataset.type, el.dataset.open);
      return;
    }
    if (el.dataset.step) {
      filters[page].page += Number(el.dataset.step);
      list();
      return;
    }
    const a = el.dataset.action;
    if (!a) return;
    switch (a) {
      case "close":
        close();
        break;
      case "search":
        search();
        break;
      case "new":
        form(page === "overview" ? "runs" : page);
        break;
      case "reset":
        filters[page] = defaultFilters();
        library();
        break;
      case "edit":
        form(modal.type, pick(modal.type, modal.id));
        break;
      case "derive": {
        const r = pick(modal.type, modal.id);
        if (modal.type === "ideas")
          form("designs", null, { ideaId: r.id, baselineId: r.baselineId });
        else
          form("runs", null, {
            designId: r.id,
            baselineId: r.baselineId,
            environmentId: r.environmentId,
          });
        break;
      }
      case "archive": {
        const { type, id } = modal,
          r = pick(type, id);
        el.disabled = true;
        try {
          await save(type, id, r.version, { archived: !r.archived });
          close();
          notify(r.archived ? "记录已恢复" : "记录已归档");
        } catch (err) {
          dialogRoot.querySelector(".dialog-error").textContent = err.message;
          el.disabled = false;
        }
        break;
      }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "k" &&
      (!modal || modal.mode === "search")
    ) {
      e.preventDefault();
      search();
    }
  });
  window.addEventListener("hashchange", () => {
    if (modal) close();
    render();
    window.scrollTo(0, 0);
  });
  async function load() {
    const res = await fetch("/api/records", { cache: "no-store" });
    if (!res.ok) throw Error("无法读取研究数据库");
    Object.assign(data, await res.json());
    render();
  }
  load().catch(() => {
    document.getElementById("app").innerHTML =
      '<div class="boot">研究数据暂时无法读取。<button class="btn btn-secondary" id="retry-load">重新加载</button></div>';
    document.getElementById("retry-load").onclick = () => location.reload();
  });
})();
