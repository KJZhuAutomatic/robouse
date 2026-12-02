# RoboUse 研究工作台

[打开私有站点](https://robouse-research-lab.zkjclzy.chatgpt.site)

总览展示最近运行、基线和待推进研究。实验目录支持按套件名称、运行类型、状态和基线筛选。在详情中展开逐任务结果，可以查看原始评分、种子以及仓库内的证据路径。

## 记录研究

1. 在「环境目录」登记解释器、依赖与硬件，在「基线方法」登记检查点、修订号和执行接口。
2. 在「研究想法」写下假设和证据缺口。从想法详情选择「创建设计」，补充对照条件、指标和判定标准。
3. 从设计详情选择「登记实验」。新记录继承设计、基线与环境关联。填写运行结果和证据路径后，可以从任一关联记录追溯这次实验。

站内新增、编辑和归档写入托管 D1。发生并发修改时，界面会提示刷新。归档的记录可在对应目录选择「已归档」后恢复。

## 初始资料与更新

2026-12-01 的机器快照包含 69 条运行记录、20 个环境和 9 个基线。初始资料位于 [data](data/)。

- [runs.json](data/runs.json) 收录批量评测、部署验收、环境自检与服务链路检查。计数使用任务、种子和轮次去重。成功回合按有效评分达到 1 统计。无有效评分的回合保留状态，链路检查单列。
- [inventory.json](data/inventory.json) 收录环境包版本、策略检查点、控制基线、研究想法和实验设计。每条记录附仓库相对路径。π0 配对种子复测是依据验收结果提出的草案。
- 仓库证据路径指向研究机器上的文件。站点保存摘要和逐任务评分。原始轨迹、视频、模型文件及环境归档仍由本仓库管理。

从 RoboUse 仓库根目录运行以下命令，可将机器上当前受支持的运行记录更新到发布快照。

```sh
python3 research-site/scripts/extract_runs.py . research-site/data/runs.json
```

更新环境和基线目录时保留已有的稳定 ID。对快照的修改在重新构建并发布 Sites 版本后上线。站内编辑按记录 ID 存储，更新快照时可保留研究备注及后加的关联。

## 本地开发

需要 Node.js 22.13 或以上版本、npm 和 Python 3。以下命令在本站目录执行。

```sh
npm ci
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB \
  --local --config dist/server/wrangler.json --persist-to .wrangler/state \
  --file drizzle/0000_research_records.sql
npm start
```

首次初始化本地库时执行建表迁移。之后可直接使用 `npm run dev` 调试。忽略的 `.wrangler/state` 保存本地预览的数据。Sites 发布时使用 [.openai/hosting.json](.openai/hosting.json) 声明的 D1 绑定并应用 [Drizzle 迁移](drizzle/)。

首页机械臂画面取自仓库的 [ManiSkill 套件图](../docs/img/suites/maniskill.webp)。
