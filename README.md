# Amazon Agent Harness

日常使用请先看 [产品使用说明与功能介绍](docs/USER-GUIDE.md)。

接手开发请先看 [项目交接](docs/HANDOFF.md)，试用和复验步骤见 [项目交付说明](docs/DELIVERY.md)。

从 [项目介绍](docs/PROJECT-OVERVIEW.md) 了解项目目标、原版与迁移版功能、架构和技术选型、数据迁移、验收结果及本地运行方式。

最终版服务于日常 Amazon 运营和上架前准备，覆盖竞品分析、关键词库、Listing 文案、广告架构，以及主图、副图和 A+ 图片内容规划与生图提示词。 [运营功能与验收目标](docs/PROJECT-OVERVIEW.md#1-最终版要完成的运营工作)

这是 Amazon Agent 的独立迁移演练项目。DeepSeek Harness 提供原生聊天和插件入口。左侧「数据管理」提供产品资料和 Listing 文案入口。见 [界面接入与验证](docs/COMMERCE-UI-INTEGRATION-2026-11-12.md) 和 [数据管理规划](docs/DATA-MANAGEMENT-PLAN-2026-11-12.md)。

原项目位于 `E:/AI-Workspace/amazon agent`。已用隔离 PostgreSQL 副本验证产品数据迁移和单 SKU 包装数量修改。

在「运营流程」打开「整款 Listing」，选择站点后生成待审文案、预览 HTML，再保存到 PostgreSQL。每款商品每个站点保留当前版和上一版。示例文案可从示例模式下载。见 [Listing 操作与验收](docs/DELIVERY.md#商品页-listing)。

多 SKU 商品一次生成父体及各子体。同一份 HTML 包含整套文案和上架前待确认项，支持中英对照逐字段复制及下载。编辑区支持修改首个子体的文案。

整款生成支持 2–12 个 SKU。运营模式默认使用仓库内固定的 Listing 写作、商品资料采集及欧洲站本地化 Skill。生成器校验六段 HTML 描述及后台词字节，输出中英对照、五点整组复制及后台词逐词说明。

词库需要补充时，可设置 `AMAZON_LISTING_SKILL_TERMS_FILE` 指向本地 JSON。文件含目标 `workspace`、`product`、`country` 及已核对的 `entries: [{word, zh}]`，也可记录 `unverifiedClaims` 字符串数组供生成时排除待核实声明。规则仅应用于匹配的商品和站点。原词库中的词优先，库外词标为补充词。

在「运营流程」选择商品和站点，打开「竞品分析」，上传含 ASIN 和竞品数据的 .xlsx，按固定 Skill 生成并下载结果 Excel。见 [竞品分析操作](docs/DELIVERY.md#商品页竞品分析)。

在「运营流程」打开「广告架构」，可以用站点词库为整款商品生成一套 Sponsored Products 方案。已有的 Listing 和竞品证据可用于补充。见 [广告架构操作](docs/DELIVERY.md#商品页广告架构)。

在「运营流程」打开「图片规划」后选择图片 SKU，可生成一张主图、所选数量的副图及 4–7 个 A+ 模块的逐图需求，并复制每张图的正负生图提示词。默认使用固定的图片制作与 5S 提示词规则，输出视觉方向、参考范围、设计画幅、中英叠加文案及 A+ 上传文本。见 [图片规划操作](docs/DELIVERY.md#商品页图片规划)。

Listing、竞品分析、词库分类、广告架构与图片规划入口均显示「操作指南」。[规则清单](rules/amazon/manifest.json)记录源文件、SHA-256 和入口绑定。启动时校验规则副本，无需配置源仓库路径。新产物保留执行时的规则版本和摘要。更新源规则时须更新副本及清单、提高版本号，并重跑对应入口验收。

PostgreSQL 试运行通过同一个原生聊天入口连接隔离数据库。使用指定试验数据库的 `AMAZON_P1_DATABASE_URL` 后运行 `./start-p0.ps1 -PostgresPilot`。进度与复验方式见 [PostgreSQL 合成闭环](docs/POSTGRES-PILOT-2026-11-24.md)。

数据管理可查看迁移演练库中的实际产品、SKU 与项目来源。将只读连接串放入 `AMAZON_LEGACY_DATABASE_URL`，将对账通过的暂存 schema 名放入 `AMAZON_LEGACY_SCHEMA`，再启动。浏览器会默认打开只读产品目录，并提供示例 Listing 入口。见 [迁移与恢复演练](docs/LEGACY-DATA-REHEARSAL-2026-11-24.md)。

SKU 包装数量修改使用独立演练模式。打开「数据管理」，在产品页点击目标 SKU 的「在对话中修改数量」，对当前 SKU 查询或指定新数量。聊天显示 PostgreSQL 收据，重新打开产品页即可核对。产品页也提供 `/pack-quantity` 命令入口。见 [启动和验收记录](docs/SKU-QUANTITY-REHEARSAL-2026-11-30.md)。

日常开发库的普通对话可按商品名查询当前包装分组，并通过回复中的链接打开产品详情。明确说「把铝合金门锁的 2 对装改成 3 对装」可保存整组数量。配件及历史文案需按新包装复核。 [对话中的分组查询与修改](docs/DELIVERY.md#对话中的分组查询与修改)

产品详情的「产品档案」提供当前版和上一版的 SKU 数量、规格及档案原文。见 [档案查看与验收](docs/PRODUCT-ARCHIVE-VIEW-2026-12-01.md)。

## 安装与启动

日常迭代可用 `./start-p0.ps1 -LocalCatalog` 固定连接同一个多商品开发库。在聊天中发送「增加一个斜坡垫产品」可直接创建空白商品，收到资料后在原商品上传和分次补充。「添加商品」也可创建未命名商品或导入已有 v5 商品包。 [共用商品库配置和新增流程](docs/DELIVERY.md#日常开发共用商品库)

新聊天在输入框上方显示五张方形运营卡片。打开任务后，卡片缩成圆形图标，跟随聊天区右边缘。聊天区较窄时，五个图标在右上方横排。商品可从与输入框对齐的「产品库」入口打开。左侧导航可收起，并可回到已开始的任务。上传 `.md` 关键词后可生成 Listing 和广告架构。保存当前 Listing 后可做图片规划。竞品分析可以独立上传 `.xlsx` 并生成结果。 [流程和人工检验](docs/DELIVERY.md#产品运营流程与人工检验)

接收方解压完整项目包后，在 Windows 安装 Node.js 24.9.0 或以上，再在解压目录打开 PowerShell。插件和固定 Skill 随包交付，解压位置任意，无需原版仓库或额外安装 Skill。上游及依赖版本见 `upstream.json` 和 `package-lock.json`。

```powershell
npm ci
./start-p0.ps1
```

上述命令启动基础示例，默认端口为 3081。打开进程输出的本地认证链接，妥善保管其中的 token。首次启动会在解压目录内的 `.harness-home` 创建专用 Profile。插件路径以 `probe.patch.yml` 所在位置为基准。

要使用产品库及运营功能，在独立 PostgreSQL 中导入单独交接的私有产品数据包，配置导入结果对应的数据库和 schema，然后启动 `./start-p0.ps1 -QuantityRehearsal`。模型使用接收方在 Harness 原生设置中配置的凭据，或当前终端的 `DEEPSEEK_API_KEY`。见 [接收和运行](docs/DELIVERY.md#3-接收和运行)。

交付程序时，在仓库根目录执行 `git archive --format=zip -o amazon-agent-harness.zip HEAD`，打包已提交的项目文件及固定 Skill。数据库、业务资料、附件、账号凭据及会话按需私下另行交接。

## P0 早期验收记录

下面两节保留 2026-11-12 的 P0 验证范围。当前进展和待验收事项见 [项目介绍](docs/PROJECT-OVERVIEW.md)。

- npm 安装 654 包，`dsh --version` 为 0.2.2-rc.1。发布标签 commit 为 66491b05e3f05ad35bcdd4f6cd7ed26041d9e3db；标签映射不等于对发布包源码的独立重现构建。
- Windows 原生 Web 加载并通过本地 token 认证，自定义插件成功挂载。
- 真实 DeepSeek-V4.1-Flash 从网页调用 amazon_p0_read，读取 P0-SYNTHETIC、数量 1、revision 0。
- 网页调用 amazon_p0_update 将数量改成 2，重复同一 operationId/参数，再读取数量 2、revision 1。网页轨迹确认两次工具调用，文件核对只有一份收据。
- 重启真实 Web 进程后，原会话恢复；真实模型重放旧 operationId 和 expectedRevision=0，返回原收据，最终数量 2、revision 1。
- 独立验证实例在 3082 启动，PTY 发送 Ctrl+C 时日志出现 `amazon-p0: plugin disposed`；随后该端口无监听。验证的是关闭时资源清理，不是热卸载。
- `node --test tests/probe-store.test.mjs` 1 个综合测试通过：数量写入、重复请求、参数冲突、过期 revision、独立进程读回、特殊操作 ID 重放。`node --check` 通过。

## P0 当时待验收的关卡

这份验证完成了 P0 基础启动和合成工具闭环，不能视为生产业务迁移通过。

- 探针采用单个 JSON 文件与原子 rename，不是 PostgreSQL。PostgreSQL 未安装/集成，收据及 outbox 的数据库事务尚未实现。
- 探针每次写入使用排他锁文件，异常退出后可能遗留锁；未实现自动恢复、目录 fsync 或断电保证，不用于真实业务。
- 通用工具权限尚未收敛为电商工具白名单；本轮模型按明确指令仅调用两个合成工具，但这不等于服务端权限隔离已验收。生产资料未挂载。
- 每任务模型请求数、时限、辅助请求累计预算尚未按旧系统契约接入。
- 外部 mjs/overlay 修改没有观察到卸载回调；热重载未验收。资源清理仅通过受控进程关闭验证。
- 没有运行 Harness 上游全量测试、原项目全量测试或正式数据库恢复演练。未修改旧业务代码。

下一步先补齐工具白名单、预算及插件生命周期验证，再接 PostgreSQL 的最小业务事务/收据/outbox。业务语言整体重写仍为待验证选择。

## 证据与审查

旧项目忽略目录 `test-results/` 下保存 harness-p0-install.log、harness-p0-web.log、harness-p0-restart.log、harness-p0-web-write.jpg、harness-p0-restart.jpg。日志可能包含本地认证 URL，不入 Git。关闭验证结果写在本说明，原始 PTY 输出留在执行记录。

已审查插件、存储与测试：修正普通对象 receipt 键对 `__proto__` 的处理并增加重放验证；明确文件锁崩溃限制。原生网页读写为修正前完成的普通 operationId 流程，修正后通过独立单元验证；未将此描述成 PostgreSQL 或全项目验收。
