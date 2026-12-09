# Amazon Agent 项目交接

交接日期 2026-12-01 · 原交接功能基线 `24d322f` · 当前运行范围为独立迁移演练

后续已完成同一英国站演练 SKU 的五项运营交付复验。最新结果见 [运营演练验收](DELIVERY.md#同一商品与站点的运营演练)。

## 1. 接手这个项目要完成什么

让运营人员围绕同一个产品和 Amazon 站点，从竞品分析、整理关键词开始，完成 Listing 文案、广告架构、主图和副图及 A+ 图片规划，并拿到逐图生图提示词。产品资料、SKU、来源和版本用来支撑这些工作。库存、订单和履约继续由 ERP 承担。

| 运营任务 | 最终要交付的东西 | 当前 Harness 进度 |
| --- | --- | --- |
| 上架前竞品分析 | 有证据来源的竞品对照、卖点和差异化机会，可供文案与图片方案引用 | 已验收录入页面摘录、引用校验和报告读回 |
| 站点关键词库 | 按产品和站点整理的关键词，可查来源、分类，并供文案与广告使用 | 已验收导入、去重、人工分类和读回。Listing 和广告从同站点词库取词 |
| Listing 文案 | 基于已确认产品事实和站点关键词的标题、五点、描述、Search Terms | 已验收真实模型生成、编辑、预览、保存两版和引用读回 |
| 广告架构 | 广告活动、广告组、匹配方式和否定词，能核对关键词来源 | 已验收同站点方案、来源和冲突词过滤 |
| 主图、副图和 A+ | 逐图明确目标、卖点、画面、素材需求和生图提示词 | 已验收逐图方案、正负提示词复制和读回 |

最终验收选一个产品和一个站点，用竞品证据和关键词做出以上交付物，并能核对文案、广告和图片方案所用的产品事实和来源。Amazon 自动发布、实际投放及直接生成图片需另行确定范围。

## 2. 已跑通的基础

- **关键词库。** Ego Lite 用合成产品的英国站导入 3 行，去掉 1 个重复词，剩 2 个词。将其中一个改成核心词后重新打开产品页，页面与 PostgreSQL 读回一致。业务接口检查身份和产品归属，数据按站点隔离。 [关键词操作与验收](DELIVERY.md#产品站点关键词库)
- **自然语言修改 SKU。** 在隔离演练库中，真实 DeepSeek 将目标 SKU 每包装数量从 3 改到 4，聊天收据、产品页和 PostgreSQL 一致。已验证缺档产品可生成基础档案，并可查看当前版与上一版。 [数量验收](SKU-QUANTITY-REHEARSAL-2026-11-30.md) · [档案验收](PRODUCT-ARCHIVE-VIEW-2026-12-01.md)
- **旧数据迁移。** SQLite v5 导出包已在隔离 PostgreSQL 对账 18 张表和 8 份附件，通过同包重跑和备份恢复。产品页可下载并校验迁入的来源原件。正式数据切换、旧会话续聊和正式附件存储仍待验收。 [迁移与恢复记录](LEGACY-DATA-REHEARSAL-2026-11-24.md)
- **自动化。** 功能基线 `24d322f` 的 Node 回归有 13 项通过，使用独立 PostgreSQL。浏览器、真实模型、数据库读回分别按对应验收记录核对。 [交付与复验说明](DELIVERY.md)

## 3. 两个仓库与代码入口

原版位于 `E:/AI-Workspace/amazon agent`，保留旧 Python 工作台、SQLite 数据契约和原运营规则。迁移版位于 `E:/AI-Workspace/amazon-agent-harness`，是接手后继续开发的仓库。实现新的运营能力前，先核对原仓库对应的业务规则和已有运营 Skill，再按 Harness 的业务接口接入。

| 部分 | 职责和入口 |
| --- | --- |
| DeepSeek Harness | 锁定为 `0.2.2-rc.1`，提供原生 Web、会话、对话循环和工具调用。 [锁定版本](../upstream.json) · [运行配置](../probe.patch.yml) |
| Amazon 业务插件 | 接入工具、业务接口与 PostgreSQL 连接，校验范围和执行权限。 [插件入口](../src/plugin.mjs) · [Web 扩展](../src/client.js) |
| 站点关键词 | 读取已迁入词与站点覆盖记录，处理去重、分类和来源。 [关键词服务](../src/keyword-library.mjs) · [数据库脚本](../sql/005-keyword-library.sql) |
| 数据与版本 | 旧数据进入 `amazon_stage_<摘要>`，演练业务数据写到 `amazon_quantity`。Harness 会话在运行目录，示例 Listing HTML 在本地 `data/listings`。 [数据迁移和代码索引](PROJECT-OVERVIEW.md) · [示例 Listing 存储](../src/listing-store.mjs) |

## 4. 接手后怎么运行

1. 安装 Node.js 24.9.0 或以上，在迁移版仓库或交付包的解压目录运行 `npm ci`。插件和固定 Skill 随项目提供，启动可直接使用包内配置。 [运行配置](../probe.patch.yml)
2. 用专用 PostgreSQL 演练库导入已校验的私有导出包。将 `AMAZON_QUANTITY_DATABASE_URL` 指向演练库，`AMAZON_QUANTITY_SOURCE_SCHEMA` 指向相应的 `amazon_stage_<摘要>`。需要运行真实模型时，使用 Harness 原生设置或启动进程的 `DEEPSEEK_API_KEY`。 [数据准备和配置](DELIVERY.md#3-接收和运行)
3. 运行 `./start-p0.ps1 -QuantityRehearsal`。用进程输出的本地认证链接打开网页，默认端口 3085。在「数据管理」打开演练产品，复查英国站关键词的导入、分类和读回。只看基础示例时可以运行 `./start-p0.ps1`，默认端口 3081。 [启动与复验](DELIVERY.md#4-接收验收步骤)
4. 复跑自动化时，将 `AMAZON_MIGRATION_TEST_LEGACY_APP` 指向原仓库的 `app`，将 `AMAZON_P1_TEST_DATABASE_URL` 指向可创建临时数据库的专用测试实例，再执行下面的命令。

```powershell
$testFiles = Get-ChildItem -LiteralPath ./tests -Filter *.test.mjs -File
node --test $testFiles.FullName
```

交接时由接手人从私有渠道取得数据库备份、原始导出包和附件、所需会话备份及访问配置。Git 记录代码和文档。备份、真实商品数据、认证链接、密钥和日志保存在私有环境。 [备份边界与恢复](DELIVERY.md#5-数据保管和恢复)

交付程序时，在仓库根目录执行 `git archive --format=zip -o amazon-agent-harness.zip HEAD`，打包已提交的项目文件及固定 Skill。

词库需要补充时，可设置 `AMAZON_LISTING_SKILL_TERMS_FILE` 指向本地 JSON。文件含目标 `workspace`、`product`、`country` 及已核对的 `entries: [{word, zh}]`，也可记录 `unverifiedClaims` 字符串数组供生成时排除待核实声明。规则仅应用于匹配的商品和站点。原词库中的词优先，库外词标为补充词。

## 5. 运营复验

在同一个演练商品和站点录入竞品摘录、导入并分类关键词。从同一 SKU 生成并保存 Listing，再生成广告架构及主图、副图和 A+ 的逐图规划。根据 [运营演练验收](DELIVERY.md#同一商品与站点的运营演练) 核对来源、保存版本和站点隔离。

正式环境的权限、备份恢复与数据切换另行验收。

2026-11-12 的基础演练、当时的限制和证据索引见 [P0 早期验收记录](https://github.com/ZaiWo225/amazon-agent-harness/blob/792ecaed46481a11be7d11873329fbf7fac11300/README.md#p0-早期验收记录)。
