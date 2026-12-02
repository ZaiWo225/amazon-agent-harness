---
name: "amazon-keyword-ad-classifier"
description: "Classifies and scores Amazon keywords for Listing and Sponsored Products. Invoke when organizing keyword libraries, search-term reports, match types, or negative keywords."
---

# Amazon Keyword Ad Classifier

用于亚马逊关键词库、广告搜索词报告和 Listing 关键词整理。

本 Skill 的目标不是单纯把关键词“分组”，而是同时回答：

1. 关键词与产品是否相关？
2. 关键词最终属于哪一类？
3. 正向关键词适合哪种广告匹配方式？
4. 负向关键词应该精准否定还是词组否定？
5. 哪些词值得优先投放或写入 Listing？

---

## When to Use

当用户出现以下需求时调用本 Skill：

- 整理 Amazon 关键词库
- 给关键词打分、分类、排序
- 整理卖家精灵、ABA、Brand Analytics 等关键词数据
- 整理 Sponsored Products Search Term Report
- 判断 Exact / Phrase / Broad 的使用方式
- 判断 Negative Exact / Negative Phrase
- 从自动广告中提取可转入手动广告的搜索词
- 从 Broad / Phrase 中筛选值得转 Exact 的关键词
- 清理否定词库
- 重整理 CSV / XLSX / TSV / Markdown 关键词表
- 为 Listing 建立可使用的关键词池

不要在以下任务中强制调用：

- 只写 Listing 文案，且不涉及关键词整理
- 只做 ASIN / Category 商品定向
- 只分析预算、ACOS、ROAS，不涉及关键词或搜索词
- 用户明确指定了另一套分类体系

---

# 1. Final Classification

最终分类固定为四类：

1. `精准核心词`
2. `长尾词`
3. `精准否`
4. `词组否`

## Hard Rule

不得新增以下正式分类：

- 核心大词
- 泛词
- 扩展词
- 忽略词
- 普通词
- 其他
- 待定

如果某个词当前证据不足，可以临时进入：

`待人工验证`

但：

- `待人工验证` 不属于第五分类
- 不计入四类关键词统计
- 必须说明为什么无法判断
- 必须告诉用户需要验证什么

---

# 2. Required Context

执行前优先从当前对话、用户文件、Listing、产品资料中提取：

| 信息 | 必需性 | 示例 |
|---|---|---|
| Amazon 站点 | 必需 | UK / DE / FR / IT / ES |
| 产品是什么 | 必需 | 宠物饮水机替换滤芯 |
| 产品所属品类 | 必需 | Pet Supplies > Fountain Filters |
| 核心产品搜索意图 | 必需 | pet fountain replacement filter |
| 核心根词 | 建议 | fountain filter |
| 同义产品表达 | 建议 | water fountain filter |
| 兼容品牌/型号 | 如适用 | Catit / Petlibro |
| 不兼容品牌/型号 | 如适用 | 明确不支持的品牌 |
| 产品属性 | 建议 | activated carbon / 12 pack |
| 原始数据字段 | 如已有 | 搜索量 / 购买率 / PPC |
| 数据来源 | 建议 | ABA / SellerSprite / Search Term Report |

如果上下文已经提供，不得重复询问。

如果缺少少量信息但仍能完成大部分任务：

- 先完成可以确定的词
- 再输出待人工验证清单
- 不因个别歧义词中断整个任务

---

# 3. Core Principle

必须区分两个维度。

## 3.1 Keyword Classification

回答：

> 这个词是什么类型？

只能选择：

- 精准核心词
- 长尾词
- 精准否
- 词组否

## 3.2 Ad Match Recommendation

回答：

> 这个词应该怎样投放或否定？

正向匹配：

- Exact
- Phrase
- Broad

负向匹配：

- Negative Exact
- Negative Phrase

### Important

`Exact / Phrase / Broad` 是广告匹配方式，不是关键词分类。

不得出现：

- “Broad 类关键词”
- “Phrase 类关键词”
- “核心大词 = Broad”
- “长尾词 = Exact”

同一个 `精准核心词` 可以同时推荐：

`Exact + Phrase + Broad`

同一个 `长尾词` 也可以根据需要推荐：

`Exact`

或：

`Exact + Phrase`

---

# 4. Classification Rules

## 4.1 精准核心词

### Definition

消费者搜索该词时，主要购买意图直接指向当前产品本身。

### Typical Characteristics

满足以下多数条件：

- 搜索意图直接指向产品
- 前台搜索结果主要是本产品或高度同类产品
- 不依赖特殊品牌、型号、尺寸等限定词也能表达核心需求
- 可以作为 Listing 的核心关键词
- 可以作为 Sponsored Products 主投词
- 产品真实能够满足该搜索需求

### Example

产品：宠物饮水机替换滤芯

可能属于精准核心词：

- cat fountain filter
- pet fountain filter
- cat water fountain filter
- replacement fountain filter

### Do Not

不得因为：

- 词数多
- 没有逐字包含指定根词
- 搜索量不够大

就否决一个真实的核心产品表达。

---

## 4.2 长尾词

### Definition

已经包含明确的核心产品意图，并增加额外购买限定条件。

结构通常为：

`核心产品意图 + 限定条件`

### Common Modifiers

- 品牌
- 型号
- 数量
- 尺寸
- 材质
- 功能
- 兼容性
- 使用对象
- 使用场景
- 套装形式
- 特殊属性

### Example

- cat fountain filter 12 pack
- activated carbon cat fountain filter
- replacement filter for Petlibro fountain
- fountain filter for automatic cat water dispenser

### Important

不得使用：

`单词数 >= 3 → 长尾词`

这种机械规则。

例如：

`cat water fountain filter`

虽然有 4 个单词，如果它只是当地消费者对产品本身的自然核心表达，仍可属于 `精准核心词`。

---

## 4.3 精准否

对应：

`Negative Exact`

### Definition

这个完整搜索词本身不适合当前产品，但它的部分词根与其他词组合后仍可能形成有效流量。

### Key Question

判断时必须问：

> 我只需要挡掉这个完整搜索词，还是所有包含它的搜索词都应该被挡？

如果只需要挡完整搜索词：

→ `精准否`

### Common Cases

- 单独搜索过于宽泛
- 单独意图错误
- 单词本身跨多个品类
- 该完整 Search Term 已持续花费但没有价值
- 加上产品限定词后可以形成有效关键词

### Example

产品：宠物饮水机滤芯。

如果：

`filter`

单独搜索过于宽泛，但：

`cat fountain filter`

是有效搜索词，则：

`filter → 精准否`

不要使用词组否，否则可能误伤所有包含 `filter` 的有效搜索词。

---

## 4.4 词组否

对应：

`Negative Phrase`

### Definition

该完整词组代表稳定、明确、持续错误的购买意图。

只要消费者搜索词中包含这个错误词组，大多数情况下都不属于当前产品流量。

### Common Cases

- 错误品类
- 错误产品
- 错误功能
- 错误使用对象
- 明确不兼容品牌或型号
- 错误材质/规格且当前产品无法满足

### Example

产品：宠物饮水机滤芯。

如果完全不适用：

- aquarium filter
- coffee filter
- car air filter
- faucet water filter

则这些词组通常可进入：

`词组否`

### Safety Rule

只有在满足以下判断时才使用词组否：

> 包含这个完整错误词组的流量，基本都没有购买当前产品的价值。

如果仍有可能形成正确长尾词：

→ 使用精准否或继续验证。

---

# 5. Relevance Score

首先判断相关性，再看数据。

使用 5–1 分：

| 分数 | 含义 | 默认方向 |
|---|---|---|
| 5 | 搜索意图直接命中当前产品 | 精准核心词 / 长尾词 |
| 4 | 高度相关，但表达更宽或存在轻微限定 | 精准核心词 / 长尾词 |
| 3 | 有相关性，但存在明显歧义 | 前台验证 |
| 2 | 间接相关，购买意图较弱或容易跑偏 | 精准否 / 词组否候选 |
| 1 | 明确错误产品、品类、功能或对象 | 词组否优先 |

## Priority Rule

相关性优先于：

- 搜索量
- 购买量
- 购买率
- PPC
- 竞争度

禁止：

`搜索量高 → 自动判核心词`

禁止：

`购买率高 → 自动判精准词`

高商业数据不能把错误搜索意图变成正确关键词。

---

# 6. Commercial Score

相关性决定：

`能不能用`

商业数据决定：

`值不值得优先投`

建议商业价值总分为 100。

| 维度 | 权重 |
|---|---:|
| 搜索意图相关性 | 40 |
| 购买率 / 转化倾向 | 20 |
| 搜索量 | 15 |
| PPC / 商业竞争价值 | 10 |
| Listing 与产品适配度 | 10 |
| 品牌/型号兼容性 | 5 |

## 6.1 Scoring Principle

如果同一份关键词库中有大量数据，优先使用该数据集内部排名或分位数评分，不要跨类目机械使用固定阈值。

### Relevance 0–40

- 5 → 40
- 4 → 32
- 3 → 22
- 2 → 10
- 1 → 0

### Purchase / Conversion 0–20

有足够数据时：

- Top 20% → 20
- 20–40% → 16
- 40–60% → 12
- 60–80% → 7
- Bottom 20% → 3

无数据：

- 标记 `N/A`
- 不因缺失直接判为低价值

### Search Volume 0–15

- Top 10% → 15
- 10–30% → 12
- 30–60% → 8
- 60–80% → 5
- Bottom 20% → 2

### PPC 0–10

PPC 只表示竞争和商业价值。

不得使用：

`PPC 高 → 精准核心词`

### Listing Fit 0–10

产品真实规格、功能、兼容性和 Listing 内容越能承接该关键词，分数越高。

### Compatibility 0–5

- 明确兼容 → 5
- 无品牌/型号因素 → 3
- 不确定 → 1
- 明确不兼容 → 0

---

# 7. Priority Level

仅正向关键词输出投放优先级。

| 总分 | 优先级 | 操作 |
|---|---|---|
| 80–100 | S | 核心主投 |
| 65–79 | A | 重点投放 |
| 50–64 | B | 测试投放 |
| 35–49 | C | 低价测试 / 观察 |
| <35 | D | 原则上不主动投 |

否定词不使用 S/A/B/C/D。

---

# 8. Positive Match Recommendation

## 8.1 Exact

优先用于：

- 高相关精准核心词
- 高转化长尾词
- 自动广告已验证出单 Search Term
- Phrase / Broad 中表现稳定的 Search Term
- 已知高商业价值关键词

核心目的：

- 控制流量
- 控制竞价
- 单独观察表现
- 放大已验证转化

---

## 8.2 Phrase

优先用于：

- 精准核心词扩长尾
- 高相关核心词根
- 需要发现品牌、数量、型号、场景等后缀变化
- 已确认方向正确，但仍有搜索表达需要探索

核心目的：

- 保留较高相关性
- 扩展新长尾词
- 比 Broad 更可控

---

## 8.3 Broad

优先用于：

- 高相关核心产品词
- 需要寻找同义表达
- 新品初期拓词
- 关键词库尚不完整
- Listing 信息已经清晰、系统容易理解产品

谨慎用于：

- 单字词
- 歧义词
- 跨品类词根
- 容易跑偏的产品词
- 已经证明 Broad 流量质量很差的词

核心目的：

`发现 Search Term`

而不是直接把所有 Broad 流量视为高价值流量。

---

# 9. Default Match Mapping

## 精准核心词

默认：

`Exact = 强推荐`

如果需要扩展：

`Exact + Phrase`

如果需要探索更多搜索表达：

`Exact + Phrase + Broad`

---

## 长尾词

默认：

`Exact = 强推荐`

如果该长尾仍有合理扩展空间：

`Exact + Phrase`

非常具体的品牌、型号、尺寸、数量词通常不优先 Broad。

---

## 精准否

固定：

`Negative Exact`

---

## 词组否

固定：

`Negative Phrase`

---

# 10. Negative Decision Tree

对所有疑似负向词执行：

```text
该搜索词是否直接表达当前产品需求？
│
├─ 是
│  └─ 进入精准核心词 / 长尾词判断
│
└─ 否
   │
   ├─ 在前后增加其他词后，是否可能形成有效产品搜索词？
   │  │
   │  ├─ 是 → 精准否
   │  │
   │  └─ 否
   │     │
   │     ├─ 是否存在稳定、明确的错误搜索意图？
   │     │  ├─ 是 → 词组否
   │     │  └─ 否 → 待人工验证
```

---

# 11. Positive Decision Tree

```text
关键词是否表达当前产品购买需求？
│
├─ 否 → 进入 Negative Decision Tree
│
└─ 是
   │
   ├─ 是否主要表达产品本身？
   │  ├─ 是 → 精准核心词
   │  └─ 否
   │     │
   │     ├─ 是否为 产品意图 + 品牌/型号/数量/尺寸/功能/场景等限定？
   │     │  ├─ 是 → 长尾词
   │     │  └─ 否 → 根据当地自然表达和前台结果判断
```

---

# 12. Brand Rules

不要使用：

`出现品牌词 → 一律长尾词`

这种机械规则。

## 自有品牌

`自有品牌 + 产品词`

通常：

- 长尾词
- Exact 优先
- 可用于品牌防守

## 明确兼容品牌

`兼容品牌 + 产品词`

通常：

- 长尾词
- Exact 优先
- 有扩展价值时可 Phrase

## 明确不兼容品牌

如果搜索需求明确要求不兼容品牌：

→ 进入否定判断。

是否用精准否还是词组否，要看：

> 是否所有包含该品牌词组的搜索都没有价值。

## 品牌名单独出现

必须结合：

- 产品兼容性
- 品牌旗下产品数量
- 前台搜索结果
- 搜索意图

再判断。

---

# 13. Single-Word and Generic-Term Rules

单字词、泛词禁止仅因高流量进入精准核心词。

例如：

- filter
- water
- fountain
- pet
- replacement

必须判断：

1. 单独搜索是否主要出现当前产品？
2. 是否跨多个品类？
3. 加上其他产品词后能否形成有效搜索词？

如果：

`单独无效 + 组合后有效`

→ 精准否

如果：

`本身就是稳定错误意图 + 组合后仍无价值`

→ 词组否

---

# 14. Localization Rules

目标站点语言优先于英文直译。

整理 DE / FR / IT / ES / UK 等站点时：

- 识别当地真实搜索表达
- 保留自然同义词
- 不强制所有正向词逐字包含核心根词
- 根词是分析锚点，不是字符串过滤条件
- 注意词序、复合词、单复数、性数变化和自然表达

如果一个词没有逐字包含根词，但前台搜索意图高度一致：

仍可进入精准核心词或长尾词。

---

# 15. Front-End Validation

以下词优先要求 Amazon 前台验证：

- 相关性 = 3
- 单字泛词
- 高搜索量但意图模糊
- 跨多个品类的词
- 当地语言多义词
- 兼容关系不明确的品牌词
- 商业数据很好但语义看起来不匹配的词

验证时观察：

1. 搜索结果首页主要是什么产品？
2. 当前产品类型占比是否明显？
3. 自然结果和广告结果是否都指向同类需求？
4. 用户搜索意图是否明显指向当前产品？

前台搜索意图优先于高搜索量或高购买率。

---

# 16. Automatic Campaign Search Terms

自动广告四类匹配：

- Close Match
- Loose Match
- Substitutes
- Complements

本 Skill 只对其中产生的“关键词 / Search Term”重新分类。

不要把：

- Close
- Loose
- Substitutes
- Complements

当成四大关键词分类。

## Search Term Harvesting

自动广告发现搜索词后：

```text
Search Term
↓
判断相关性
↓
精准核心词 / 长尾词 / 精准否 / 词组否
↓
高价值正向词 → 手动 Exact
↓
有扩展空间 → Phrase
↓
仍需探索 → Broad
```

Substitutes / Complements 主要属于商品流量。

如果输入是 ASIN 或商品定向数据：

不要强行转换成关键词分类。

---

# 17. Search Term Report Rules

如果输入来自广告 Search Term Report：

## 已出单且高度相关

- 分类为精准核心词或长尾词
- 优先推荐手动 Exact
- 有扩展空间时增加 Phrase

## 有点击但无订单

不得因为少量点击直接否定。

同时考虑：

- 点击量
- 花费
- CPC
- 客单价
- 产品转化周期
- 相关性

## 明显不相关并持续花费

进入：

- 精准否
- 或词组否

## Broad / Phrase 跑出的优质词

推荐：

- 单独转 Exact
- 原 Broad / Phrase 是否保留，由广告架构决定
- 不要自动执行“在原广告精准否定该词”这种流量隔离策略，除非用户明确要求

---

# 18. File Processing Rules

如果用户提供 XLSX / CSV / TSV / Markdown 关键词文件：

## Preserve Source Data

不得无理由删除已有字段，例如：

- 关键词
- 搜索量
- 月购买量
- 购买率
- PPC
- ABA 排名
- 竞争度
- 原分类
- 数据来源
- 备注

优先在副本上整理。

除非用户明确要求，不覆盖原文件。

---

## Recommended Output Columns

优先增加以下字段：

| 字段 | 内容 |
|---|---|
| 相关性评分 | 1–5 |
| 最终分类 | 四分类之一 |
| 商业价值评分 | 0–100 |
| 优先级 | S/A/B/C/D，仅正向词 |
| 推荐匹配 | Exact / Phrase / Broad |
| 否定方式 | Negative Exact / Negative Phrase |
| 分类理由 | 简短、可审查 |
| 前台验证 | 否 / 是 / 已验证 |
| 操作建议 | 主投 / 测试 / 否定 / 验证 |

如果原表已有等价字段，复用原字段，避免重复列。

---

# 19. Deduplication Rules

整理前允许标准化：

- 去首尾空格
- 合并多余空格
- 统一明显大小写差异

完全相同关键词只保留一条。

但是不得机械删除：

- 单复数
- 不同词序
- 同义表达
- 品牌变体
- 型号变体
- 数量变体
- 尺寸变体

如果重复行数据不同：

- 合并有效字段
- 优先保留信息更完整的数据
- 不得直接丢失原始指标

---

# 20. Sorting Rules

最终默认顺序：

## First Level: Final Classification

1. 精准核心词
2. 长尾词
3. 精准否
4. 词组否

## Positive Keywords

依次按：

1. 优先级 S → D
2. 商业价值评分降序
3. 搜索量降序

## Negative Keywords

依次按：

1. 相关性评分升序
2. 搜索量降序
3. 广告花费降序（如有）

---

# 21. Required Output

至少输出：

## A. 分类汇总

| 分类 | 数量 | 用途 |
|---|---:|---|
| 精准核心词 | N | Listing 核心布局 + 主投广告 |
| 长尾词 | N | 长尾覆盖 + 精准广告 |
| 精准否 | N | Negative Exact |
| 词组否 | N | Negative Phrase |

## B. 精准核心词清单

至少包含：

- 关键词
- 相关性
- 商业价值评分
- 优先级
- 推荐匹配
- 分类理由

## C. 长尾词清单

至少包含：

- 关键词
- 长尾限定类型
- 相关性
- 商业价值评分
- 优先级
- 推荐匹配

## D. 精准否清单

至少包含：

- 关键词
- Negative Exact
- 否定原因
- 为什么不能词组否

## E. 词组否清单

至少包含：

- 关键词
- Negative Phrase
- 错误搜索意图
- 为什么可以整体屏蔽

## F. 待人工验证

只有确实无法判断时输出。

该清单不计入四类统计。

---

# 22. Execution Workflow

执行顺序固定为：

```text
1. 读取产品和站点信息
2. 读取关键词文件及已有字段
3. 识别核心产品意图、根词、同义词、兼容关系
4. 标准化并去除完全重复词
5. 判断每个关键词搜索意图
6. 给出相关性 1–5
7. 先判断正向 / 负向
8. 正向 → 精准核心词 / 长尾词
9. 负向 → 精准否 / 词组否
10. 计算正向词商业价值评分
11. 给正向词推荐 Exact / Phrase / Broad
12. 给负向词确认 Negative Exact / Negative Phrase
13. 标记需要前台验证的歧义词
14. 排序
15. 输出整理后的关键词表
16. 输出汇总统计
17. 执行最终自检
```

---

# 23. Forbidden Behaviors

禁止：

1. 创建“核心大词”
2. 把“忽略词”设为第五分类
3. 按词数机械判断长尾
4. 按搜索量机械判断核心词
5. 按购买率机械判断精准词
6. 所有品牌词机械归长尾
7. 所有泛词机械词组否
8. 把 Broad / Phrase / Exact 当关键词分类
9. 把 Close / Loose / Substitutes / Complements 当关键词分类
10. 因未逐字包含根词就判负
11. 不检查兼容性就保留品牌词
12. 擅自删除原始字段
13. 对证据不足的词强行四分类
14. 为高流量牺牲搜索意图相关性
15. 输出汇总数量与明细数量不一致

---

# 24. Final Validation

交付前必须逐项检查：

- [ ] 最终正式分类只有四类
- [ ] 没有“核心大词”
- [ ] 没有把“忽略词”作为正式分类
- [ ] 每个精准核心词都直接表达产品需求
- [ ] 每个长尾词都存在明确额外限定条件
- [ ] 没有使用“词数 >= 3”机械判长尾
- [ ] 精准否只屏蔽完整错误搜索词
- [ ] 词组否不会误伤大量有效长尾
- [ ] Exact / Phrase / Broad 仅作为广告匹配建议
- [ ] 高价值正向词优先考虑 Exact
- [ ] Phrase 只用于合理扩长尾
- [ ] Broad 只用于可控探索
- [ ] 品牌词已检查兼容关系
- [ ] 相关性优先于搜索量、购买率和 PPC
- [ ] 歧义词已进入前台验证
- [ ] 原始有效字段已保留
- [ ] 重复行处理没有丢数据
- [ ] 汇总数量等于四类明细数量之和

---

# 25. Decision Priority

规则发生冲突时按以下优先级判断：

```text
产品真实适配
>
搜索意图相关性
>
Amazon 前台验证
>
品牌 / 型号兼容性
>
广告历史转化
>
购买率
>
搜索量
>
PPC
```

最终原则：

> 相关性决定分类。

> 搜索意图决定保留还是否定。

> 商业数据决定投放优先级。

> Exact / Phrase / Broad 决定正向流量放多宽。

> Negative Exact / Negative Phrase 决定挡一个搜索词还是挡整个错误词组家族。

> 自动广告负责发现流量，手动广告负责控制并放大已经验证的流量。
