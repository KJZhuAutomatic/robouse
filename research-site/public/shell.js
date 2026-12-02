(() => {
  "use strict";
  const paths = {
    overview:
      '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
    runs: '<path d="M9 3h6m-5 0v6l-6.2 9.3A1.7 1.7 0 0 0 5.3 21h13.4a1.7 1.7 0 0 0 1.5-2.7L14 9V3M7.3 15h9.4"/>',
    environments:
      '<path d="m12 2.5 9 5v9l-9 5-9-5v-9zM3.7 7.9l8.3 4.6 8.3-4.6M12 12.5v8.6"/>',
    baselines:
      '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9.3 9 5 9-5M3 16.6l9 5 9-5"/>',
    ideas:
      '<path d="M9 17c0-1.8-.8-2.6-2-3.8a7 7 0 1 1 10 0c-1.2 1.2-2 2-2 3.8H9Zm.5 3h5M11 22h2"/>',
    designs:
      '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M9 3h6v3H9zM8 11h8m-8 4h5"/>',
    search: '<circle cx="10.7" cy="10.7" r="6.8"/><path d="m16 16 4.4 4.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    branch:
      '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M6 7.2v9.6M18 8.2c0 5-4 6.8-8 6.8H6"/>',
    workspace:
      '<rect x="3" y="4.7" width="18" height="14.6" rx="2.3"/><path d="M9.4 5v14"/>',
    focus:
      '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3"/><circle cx="12" cy="12" r="2.8"/>',
    activity: '<path d="M3 12h4l3-7 4 14 2.7-7H21"/>',
    layers: '<path d="M4 18h16m-14-3v-4m6 4V5m6 10V8"/>',
    notebook:
      '<path d="M6 4h12a2 2 0 0 1 2 2v14H8a3 3 0 0 1-3-3V5a1 1 0 0 1 1-1ZM5 17a2 2 0 0 1 2-2h13M9 4v11"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.6 2"/>',
    file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  };
  const icon = (name, size = 18) =>
    `<svg aria-hidden="true" class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.file}</svg>`;
  const esc = (value = "") =>
    String(value ?? "").replace(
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
  const nav = {
    overview: "研究总览",
    runs: "实验记录",
    environments: "环境目录",
    baselines: "基线方法",
    ideas: "研究想法",
    designs: "实验设计",
  };
  const mark = `<svg width="38" height="40" viewBox="0 0 40 42" fill="none" aria-hidden="true"><path d="M3 8.5 9.3 3h20L36 9.6v9l-6.2 5.5 8.4 12.5H26.5l-8.3-13.4h-4.8v13.4H3V17.4h20.4l2.7-2.2v-2.5l-2.3-2.1H3z" fill="currentColor"/></svg>`;
  const dateLabel = (value) => {
    const match = String(value || "").match(/^\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : "—";
  };
  const statusClass = (status) => {
    const s = String(status ?? "").toLowerCase();
    if (/失败|异常|错误|中断|fail|error|blocked/.test(s)) return "status-red";
    if (/部分|待|草案|计划|未|筹备|待定|planned|draft|unknown/.test(s))
      return "status-amber";
    if (/运行中|进行中|分析中|running|active/.test(s)) return "status-blue";
    if (
      /成功|完成|可用|就绪|部署|已归档|已验证|通过|验证通过|ready|success|completed|pass/.test(
        s,
      )
    )
      return "status-green";
    return "status-neutral";
  };
  const pill = (status) =>
    `<span class="status-pill ${statusClass(status)}">${esc(status || "待核对")}</span>`;
  const openAttrs = (row, type) =>
    `data-open="${esc(row.id)}" data-type="${type}"`;
  function sideLink(id, page, counts) {
    const isActive = page === id;
    const count =
      ["runs", "baselines"].includes(id) && Number.isFinite(counts[id])
        ? `<span class="nav-count">${counts[id]}</span>`
        : "";
    return `<a class="nav-link${isActive ? " current" : ""}" href="#${id}"${isActive ? ' aria-current="page"' : ""}>${icon(id, 19)}<span>${nav[id]}</span>${count}</a>`;
  }
  function renderShell({
    page = "overview",
    title = nav[page],
    subtitle = "",
    counts = {},
  } = {}) {
    const root = document.getElementById("app") || document.body;
    root.innerHTML = `<div class="lab-layout"><a class="skip-link" href="#content">跳至页面内容</a>
      <aside class="lab-aside" id="lab-aside" aria-label="站点导航"><div class="aside-inner">
        <a class="brand" href="#overview" aria-label="RoboUse 研究总览"><span class="brand-mark">${mark}</span><span class="brand-type"><b>RoboUse</b><span>RESEARCH LAB</span></span></a>
        <button type="button" class="nav-close icon-button" aria-label="关闭导航">${icon("close")}</button>
        <nav class="lab-nav"><div class="nav-group"><p>研究工作台</p>${["overview", "runs", "environments", "baselines"].map((id) => sideLink(id, page, counts)).join("")}</div>
        <div class="nav-group"><p>研究规划</p>${["ideas", "designs"].map((id) => sideLink(id, page, counts)).join("")}</div></nav>
        <div class="aside-footer"><span class="repo-icon">${icon("branch", 19)}</span><span><strong>RoboUse</strong><small>研究仓库</small></span></div>
      </div></aside><div class="nav-backdrop" aria-hidden="true"></div>
      <div class="lab-main"><header class="lab-topbar"><div class="topbar-inner"><div class="breadcrumbs"><button class="nav-toggle icon-button" type="button" aria-expanded="false" aria-controls="lab-aside" aria-label="打开导航">${icon("menu", 21)}</button><span class="crumb-icon">${icon("workspace", 18)}</span><span class="crumb-workspace">研究工作台</span><span class="crumb-sep" aria-hidden="true">/</span><span>${esc(nav[page] || title || "")}</span></div>
        <button type="button" class="global-search" data-action="search" aria-label="搜索研究资料">${icon("search", 16)}<span>搜索研究资料</span></button></div></header>
        <main class="lab-body"><div class="heading-row"><div><h1>${esc(title || nav[page] || "")}</h1>${subtitle ? `<p class="page-subtitle">${esc(subtitle)}</p>` : ""}</div>
          <button type="button" class="btn btn-primary new-record" data-action="new">${icon("plus", 18)}<span>新建记录</span></button></div>
        <div id="content" tabindex="-1"></div></main></div></div>`;
    const layout = root.querySelector(".lab-layout");
    const toggle = root.querySelector(".nav-toggle");
    const setMenu = (open) => {
      layout.classList.toggle("menu-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      if (open) root.querySelector(".nav-close").focus();
      else toggle.focus();
    };
    toggle.onclick = () => setMenu(!layout.classList.contains("menu-open"));
    root.querySelector(".nav-close").onclick = () => setMenu(false);
    root.querySelector(".nav-backdrop").onclick = () => setMenu(false);
    root.querySelector(".lab-aside").addEventListener("click", (evt) => {
      if (evt.target.closest("a") && layout.classList.contains("menu-open"))
        setMenu(false);
    });
    layout.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape" && layout.classList.contains("menu-open"))
        setMenu(false);
    });
    root.querySelector(".skip-link").addEventListener("click", (evt) => {
      evt.preventDefault();
      root.querySelector("#content").focus();
    });
  }
  function feature(environments) {
    const target = environments.find((row) =>
      /maniskill/i.test(row.title || row.id),
    );
    const button = target
      ? `<button type="button" class="feature-open" ${openAttrs(target, "environments")}>查看环境详情</button>`
      : '<a class="feature-open" href="#environments">浏览环境目录</a>';
    return `<section class="lab-feature" aria-labelledby="lab-feature-title"><div class="feature-grid" aria-hidden="true"></div><div class="feature-figure" role="img" aria-label="ManiSkill 中的 Franka Panda 机械臂，图源为 RoboUse 仓库 docs/img/suites/maniskill.webp" title="图源：docs/img/suites/maniskill.webp"><div class="robot-frame"><img class="feature-robot" src="/hero.webp" alt=""></div><span class="focus-mark ftl"></span><span class="focus-mark ftr"></span><span class="focus-mark fbl"></span><span class="focus-mark fbr"></span></div>
      <div class="feature-copy"><div class="feature-label">${icon("focus", 16)} <span>环境聚焦</span></div><h2 id="lab-feature-title">ManiSkill <span>操作环境</span></h2><p>Franka Panda 桌面操作任务，覆盖抓取、堆叠与精密插入。</p>${button}</div>
      <span class="feature-caption" aria-hidden="true">FRANKA PANDA <i></i> MANISKILL</span></section>`;
  }
  function metric(id, label, list, unit) {
    return `<a class="metric-tile" href="#${id}"><span class="metric-head">${esc(label)}<span class="metric-icon">${icon(id, 17)}</span></span><span class="metric-data"><strong>${list.length.toLocaleString("en-US")}</strong><small>${unit}</small></span></a>`;
  }
  function recentTable(runs) {
    const rows = [...runs]
      .sort(
        (a, b) =>
          (Date.parse(b.startedAt || b.date) || 0) -
            (Date.parse(a.startedAt || a.date) || 0) ||
          String(a.title || "").localeCompare(String(b.title || "")),
      )
      .slice(0, 5);
    return `<section class="panel recent-panel"><div class="panel-header"><h2>最近实验</h2><a class="section-link" href="#runs">查看全部</a></div>
      ${rows.length ? `<div class="recent-table-wrap"><table class="recent-table"><thead><tr><th scope="col">实验名称</th><th scope="col">状态</th><th scope="col" class="date-col">日期</th></tr></thead><tbody>${rows.map((row) => `<tr><td><button type="button" class="run-link" ${openAttrs(row, "runs")} title="${esc(row.title)}"><span class="run-icon">${icon("activity", 15)}</span><span class="run-name">${esc(row.title)}</span></button></td><td>${pill(row.status)}</td><td class="mono date-col"><time>${esc(dateLabel(row.date))}</time></td></tr>`).join("")}</tbody></table></div>` : '<p class="empty-note">暂无实验记录。</p>'}</section>`;
  }
  function baselineList(baselines, runs) {
    const latest = new Map();
    for (const run of runs) {
      const timestamp = Date.parse(run.startedAt || run.date) || 0;
      if (run.baselineId && timestamp > (latest.get(run.baselineId) || 0))
        latest.set(run.baselineId, timestamp);
    }
    const sorted = [...baselines].sort(
      (a, b) =>
        (latest.get(b.id) || 0) - (latest.get(a.id) || 0) ||
        String(a.title || "").localeCompare(String(b.title || ""), "en"),
    );
    return `<section class="panel baseline-panel"><div class="panel-header"><h2>基线方法</h2><a class="section-link" href="#baselines">查看全部</a></div>
      ${
        sorted.length
          ? `<ul class="baseline-list">${sorted
              .slice(0, 5)
              .map(
                (row) =>
                  `<li><button type="button" ${openAttrs(row, "baselines")}><span class="baseline-icon">${icon("baselines", 16)}</span><span class="baseline-name">${esc(row.title)}</span>${pill(row.status)}</button></li>`,
              )
              .join("")}</ul>`
          : '<p class="empty-note">暂无基线方法。</p>'
      }</section>`;
  }
  function planningLane(id, records) {
    const active = records.filter(
      (row) =>
        !/已执行|已记录|完成|归档|暂停|取消|搁置|淘汰|closed|archived/i.test(
          row.status || "",
        ),
    );
    const chosen = [...active]
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))
      .slice(0, 2);
    return `<div class="planning-lane"><div class="lane-header"><h3>${icon(id, 17)} ${nav[id]}</h3><a class="section-link" href="#${id}">查看全部</a></div>${chosen.length ? `<ul>${chosen.map((row) => `<li><button type="button" ${openAttrs(row, id)}><span>${esc(row.title)}</span>${pill(row.status)}</button></li>`).join("")}</ul>` : "<p>暂无待推进记录。</p>"}</div>`;
  }
  function researchProgress(ideas, designs) {
    return `<section class="panel planning-panel"><div class="panel-header"><h2>待推进研究</h2></div><div class="planning-lanes">${planningLane("ideas", ideas)}${planningLane("designs", designs)}</div></section>`;
  }
  function renderOverview({
    runs = [],
    environments = [],
    baselines = [],
    ideas = [],
    designs = [],
  } = {}) {
    const node = document.getElementById("content");
    if (!node) return;
    node.innerHTML = `<div class="overview-stack"><div class="metrics-grid">${metric("runs", "实验记录", runs, "条")}${metric("environments", "环境目录", environments, "项")}${metric("baselines", "基线方法", baselines, "项")}${metric("designs", "实验设计", designs, "份")}</div>
    ${feature(environments)}<div class="overview-lower">${recentTable(runs)}${baselineList(baselines, runs)}</div>${researchProgress(ideas, designs)}</div>`;
  }
  window.ResearchUI = {
    renderShell,
    renderOverview,
    icon,
    esc,
    statusClass,
    pill,
  };
})();
