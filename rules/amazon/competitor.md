---
name: "amazon-competitor-analysis"
description: "Analyzes Amazon competitors, tiers short- and long-term targets, compares price/quantity/assortment advantages, and writes actionable notes. Invoke when reviewing competitor data or building competitor strategy."
---

# Amazon Competitor Analysis

用于任意 Amazon 站点、任意产品的竞品分析。

目标：

- 找出短期直接竞品
- 找出长期标杆竞品
- 对比价格、数量、规格、组合、材质、变体、评论与销量
- 判断我方真实优势与弱势
- 输出可直接用于 Listing、图片、广告和产品策略的结论
- 为竞品表自动生成“备注”

---

## 1. Required Inputs

执行前优先读取：

- Marketplace / 站点
- 我方产品名称
- SKU / ASIN / SPU
- 规格 / 型号
- 数量 / Pack
- 售价
- 材质
- 组合方式
- 变体结构
- 关键词
- Listing
- 竞品数据表

竞品数据建议包含：

- 商品标题
- ASIN
- 售价
- 品牌
- 评论数
- 星级
- BSR
- 月销
- 变体数量
- FBA
- 上架时间
- 数量
- 规格
- 材质
- 套装类型

缺失字段可以继续分析，但不得编造。

---

## 2. Product Baseline

先建立我方产品基准表：

| SKU | 产品 | 规格 | 数量 | 售价 | 单件价 | 产品类型 |
|---|---|---|---:|---:|---:|---|

产品类型可标记：

- 单规格
- 多规格组合
- 多数量变体
- 兼容款
- 套装
- 配件
- 主产品

---

## 3. Competitor Tiering

竞品分三层。

### A — 短期直接竞品

满足多数条件：

- 同核心关键词
- 同产品类型
- 同规格或高度接近
- 同价格带
- 同购买意图
- 消费者会直接二选一

用途：

- 价格对比
- Listing 对标
- ASIN 广告截流
- 短期抢订单

---

### B — 中期成长竞品

特点：

- 产品高度相关
- 销量 / Review / 排名明显高于我方
- Listing 和广告成熟
- 但仍属于同一核心需求

用途：

- 学习产品与运营结构
- 制定中期追赶目标

---

### S — 长期标杆竞品

特点：

- 类目前排
- 品牌强
- Review 高
- 产品矩阵成熟
- 变体丰富
- Listing / A+ / 图片成熟
- 广告覆盖强

用途：

- 长期产品矩阵
- 品牌建设
- 内容结构
- 产品升级

---

## 4. Direct Comparison Logic

每个竞品必须优先找最匹配的我方 SKU。

匹配顺序：

1. 同产品类型
2. 同规格 / 型号
3. 同购买意图
4. 同数量区间
5. 同价格区间

不得拿：

`单规格产品`

直接和：

`多规格组合装`

做简单价格对比。

---

## 5. Core Comparison Dimensions

至少比较：

- 售价
- 数量
- 单件价格
- 规格数量
- 覆盖型号
- 材质
- 套装形式
- 变体数量
- 包装 / 收纳
- Rating
- Review Count
- BSR
- 月销
- 上架时间
- FBA
- Listing 表达
- 图片 / A+
- 用户评价痛点

---

## 6. Unit Price

有数量数据时必须计算：

```text
Unit Price
=
Price / Quantity
```

不要只比较总售价。

例如：

```text
竞品：
100 pcs / £8.99

我方：
200 pcs / £9.99
```

应同时判断：

- 总价
- 数量
- 单件价
- 单位价值

---

## 7. Advantage Rules

### 7.1 Same Price, More Quantity

如果：

```text
我方价格 ≈ 竞品价格
我方数量 > 竞品数量
```

优势：

`数量优势 / Value Advantage`

备注应表达：

> 相近价格下提供更多数量，适合批量使用或备货。

---

### 7.2 Same Quantity, Lower Price

如果：

```text
我方数量 ≈ 竞品数量
我方价格 < 竞品价格
```

优势：

`价格优势`

备注应表达：

> 相同或接近数量下价格更低，具备直接价格竞争力。

---

### 7.3 Lower Unit Price

如果：

```text
我方单件价 < 竞品单件价
```

计算：

```text
Unit Price Advantage %
=
(竞品单件价 - 我方单件价) / 竞品单件价
```

优势：

`单位价值优势`

---

### 7.4 More Size Coverage

如果：

```text
我方覆盖规格 > 竞品覆盖规格
```

优势：

`规格覆盖优势`

例如：

```text
竞品：
M4 / M5 / M6 / M8

我方：
M4 / M5 / M6 / M8 / M10 / M12
```

结论：

> 我方覆盖更完整，可满足更多规格需求。

---

### 7.5 Product Matrix Advantage

如果竞品只有：

`多规格组合装`

而我方同时有：

```text
单规格 SKU
+
多规格组合装
```

优势：

`产品矩阵优势`

消费者既可以：

- 单规格批量购买
- 多规格一次备齐

备注应明确这是：

> 购买方式更灵活，而不只是 SKU 更多。

---

### 7.6 Assortment Advantage

组合装之间比较：

- 总数量
- 规格数量
- 覆盖规格
- 每规格数量分配
- 售价
- 单件价
- 收纳方式

如果我方同时：

- 数量更多
- 类型更多
- 价格接近

则标记：

`组合装综合优势`

---

### 7.7 Material Advantage

如果我方材质明显优于竞品：

例如：

```text
304 Stainless Steel
vs
Zinc-Plated Steel
```

不要只写“材质更好”。

应转换为用户价值：

- 更耐腐蚀
- 潮湿环境更适用
- 长期使用更稳定

---

### 7.8 Packaging Advantage

如果我方：

- 有分格收纳盒
- 有规格标签
- 更方便分类

则优势应表达：

`更快选型 + 更方便储存`

---

## 8. Weakness Rules

竞品分析必须同时指出我方弱势。

例如：

- 我方总价更高
- 我方单件价更高
- Review 更少
- Rating 更低
- BSR 更差
- 竞品入口价更低
- 竞品变体更多
- 竞品品牌更强

禁止为了“找优势”忽略明显弱势。

---

## 9. Short-Term Competitor Logic

优先选择：

```text
同规格
+
同产品类型
+
同价格带
+
我方存在明确优势
```

例如：

- 同价我方数量更多
- 同量我方价格更低
- 我方单位成本更低
- 我方规格覆盖更完整

这些竞品优先标记：

`A｜短期核心直接竞品`

适合：

- Manual ASIN Targeting
- Listing 对比
- 图片价值表达
- 价格策略

---

## 10. Long-Term Benchmark Logic

长期标杆优先看：

- 销量
- Review
- Rating
- BSR
- 品牌
- 变体结构
- Listing
- A+
- 图片
- 产品矩阵

长期标杆不要求我方当前具备价格优势。

重点回答：

> 为什么它长期卖得好？

---

## 11. Review Analysis

如果有评论数据，优先提取：

### Positive

- 用户为什么买
- 用户最认可什么
- 高频使用场景
- 高频价值点

### Negative

- 数量问题
- 尺寸问题
- 材质问题
- 生锈
- 包装
- 缺件
- 兼容性
- 收纳
- 质量稳定性

负面评论优先用于：

- 产品改进
- Listing 卖点
- 图片 FAQ
- 差异化

---

## 12. Remark Writing Rule

竞品表“备注”必须包含：

```text
1. 竞品与我方的直接对标关系
2. 核心价格 / 数量 / 单件价对比
3. 我方优势
4. 我方弱势
5. 竞品定位
6. 建议动作
```

推荐格式：

```text
同规格/同类型直接竞品。
竞品：数量 + 价格。
我方：数量 + 价格。
我方核心优势：……
我方弱势：……
竞品定位：短期核心 / 中期 / 长期标杆。
建议：ASIN截流 / Listing对标 / 价格观察 / 产品学习。
```

备注必须具体。

禁止：

- “有竞争力”
- “价格不错”
- “值得关注”
- “优势明显”

这种没有证据的空泛表达。

---

## 13. Recommended Spreadsheet Columns

原竞品表基础上建议新增：

| 字段 |
|---|
| 竞品数量 |
| 竞品规格 |
| 竞品产品类型 |
| 对标我方 SKU |
| 我方数量 |
| 我方售价 |
| 竞品单件价 |
| 我方单件价 |
| 单价优势% |
| 规格覆盖差异 |
| 产品矩阵差异 |
| 我方核心优势 |
| 我方弱势 |
| 竞品定位 |
| 建议动作 |
| 备注 |

保留用户原字段，不得擅自删除。

---

## 14. Output

至少输出：

### Competitor Pool

| ASIN | Tier | Brand | Price | Rating | Review | BSR |
|---|---|---|---:|---:|---:|---:|

### Product Comparison

| Dimension | My Product | Competitor | Advantage |
|---|---|---|---|

### Advantage Matrix

| Advantage | Evidence | User Value | Use |
|---|---|---|---|

### Strategy

| Competitor | Tier | My Advantage | Weakness | Action |
|---|---|---|---|---|

---

## 15. Workflow

```text
1. 读取我方产品
2. 建立我方 SKU 基准
3. 读取竞品表
4. 识别竞品产品类型
5. 匹配最适合的我方 SKU
6. 计算单件价
7. 比较数量 / 价格 / 规格 / 材质 / 组合
8. 判断我方优势
9. 判断我方弱势
10. 竞品分层 A / B / S
11. 生成建议动作
12. 写备注
13. 输出更新后的竞品表
```

---

## 16. Hard Rules

- 不只比较总价
- 有数量时必须比较单件价
- 不把不同购买意图产品直接横比
- 不把单规格和组合装简单横比
- 不为找优势忽略我方弱势
- 不把 Review 多直接等同于产品更好
- 不凭空补全竞品缺失数据
- 不把所有竞品都标记为短期核心
- 不用空泛词代替证据
- 优势必须有明确对比依据
- 备注必须包含可执行动作
- 保留用户原始表格字段

---

## 17. Final Check

交付前确认：

- [ ] 我方 SKU 基准已建立
- [ ] 每个竞品已匹配正确 SKU
- [ ] 数量已比较
- [ ] 单件价已计算
- [ ] 规格覆盖已比较
- [ ] 产品矩阵已比较
- [ ] 我方优势有证据
- [ ] 我方弱势已指出
- [ ] 竞品已分层
- [ ] 短期竞品有明确攻击理由
- [ ] 长期标杆有明确学习理由
- [ ] 备注不是空泛描述
- [ ] 建议动作可直接执行
