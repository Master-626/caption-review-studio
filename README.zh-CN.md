[English](README.md) · [打开工作台](https://master-626.github.io/caption-review-studio/) · [观看实录](https://master-626.github.io/caption-review-studio/docs/media/player.html) · [下载安装包](https://github.com/Master-626/caption-review-studio/releases/latest)

# Caption Review Studio｜字幕版本审校台

![用真实工作台画面制作的封面](docs/media/cover.png)

在本地浏览器或命令行比较两轨 UTF-8 SRT / WebVTT 字幕。工作台按组展示拆分、合并与移动，帮助审校者查看时间差和质量问题、记录决定并导出交接报告。

需要 **Node.js 22.13 或更高版本**。在源码目录运行 `npm start`，打开 `http://127.0.0.1:4173`。无需安装依赖即可查看 Harbor 样例，也可用 **Open pair** 打开自己的字幕。

### 用 Harbor 样例走完一次交接

1. [打开原创港口样例](https://master-626.github.io/caption-review-studio/)，选择 **Split · 1 → 2**。英文在同一条里说「引航室的钟」和「水线」，中文将它们分成两条。两条时间轨之间的连线显示了这次拆分。
2. 筛选 **QA findings**。米拉解开第一根缆绳那一句比参考晚 **2,050 毫秒**；扣掉全片 **1,200 毫秒**的片头变化，该句仍晚 **850 毫秒**。写下意见并按 **F** 标记。在线演示默认不落盘；若要测试刷新恢复，先在 **Open pair** 勾选 **Remember this workspace on this device**。本地安装版默认记住上次会话。
3. 从 **Export** 导出 Markdown 给剪辑师，另导出 session JSON 给接班人。接班人打开同一对原始文件，再恢复 session，即可从上次的决定继续。报告含字幕正文；session 不含两轨正文，但含审校备注。

![实际运行中的双时间轴、拆分分组和英文／中文对照](docs/media/studio.png)

### 离线安装

需要 **Node.js 22.13 或更高版本**。从 [v1.0.1 Release](https://github.com/Master-626/caption-review-studio/releases/tag/v1.0.1) 下载 `.tgz`，在下载目录运行：

```sh
npm install --global --offline --ignore-scripts ./caption-review-studio-1.0.1.tgz
caption-review studio
```

默认仅监听 `127.0.0.1:4173`。加 `--no-open` 可手动打开地址；用 `--port 4180` 可更换端口。如果已下载源码，直接执行 `node bin/caption-review.js studio` 即可，不需要装开发依赖。工作台界面为英文，可处理 UTF-8 多语言字幕。

### 可以交付什么

- **可解释的分组**：1:1、最多一拆三／三并一、插入、删除；同语种文本唯一且顺序交叉时标记移动。跨语言主要依据时间覆盖与长度，不判断翻译是否正确。
- **质量检查**：可调整七项阈值；还检查缺失、重叠、时序与空字幕。每组同时展示证据、发现和人工决定。批准不等于自动消除 QA 告警。
- **便携会话与报告**：SHA-256 将决定绑定到指定的参考／候选组合；版本变动后拒绝套用旧决定。Markdown 可交接，JSON 可供流水线读取。
- **交付字幕**：同格式写回 SRT / WebVTT，保留对应格式的编号、时间和设置等信息。仅导出候选稿；不会因为某句被标记而删掉它，也不会自动平移时间轴。
- **批量审查**：按清单处理多个项目。单个项目输入损坏，不妨碍其他项目产出报告。输出必须是新目录，便于回退和对比。

```sh
node bin/caption-review.js compare examples/harbor.reference.srt examples/harbor.candidate.vtt --out reports/harbor
node bin/caption-review.js batch examples/batch.json --out reports/drop01 --fail-on open
```

第二条命令会生成报告，并因样例仍有待审组而返回 **1**。使用已保存的会话时，可加 `--fail-on flagged`，仅在存在人工标记的组时返回 **1**，允许待审组。输入或 I/O 错误返回 **2**。[CLI 与失败恢复](docs/cli.md) · [匹配算法与局限](docs/engine.md) · [架构与本地存储](docs/architecture.md) · [竞品与需求证据](docs/research.md)。

### 从源码验证

```sh
npm ci --ignore-scripts
npm run lint
npm test
npx playwright install --only-shell chromium
npm run test:e2e
node scripts/package-smoke.mjs
npm run build:site
```

Lint 使用 Node 检查 JavaScript 语法。核心、CLI、本地服务器和实际浏览器导入／导出／恢复均有测试；安装包验证会重复打包，比较 SHA-256，再断网模式安装并执行 CLI。[实录复现说明](docs/media/README.md) · [贡献指南](CONTRIBUTING.md)。

项目采用 [MIT](LICENSE) 许可。代码、港口故事、测试样例和原创视觉均为本项目在 AI 辅助下制作。截图与英文字幕演示视频均来自实际运行，不含影视片段、客户字幕或私人数据。
