---
name: "amazon-sp-ad-architecture"
description: "Builds Amazon Sponsored Products ad architectures for any product or marketplace. Invoke when creating, restructuring, or optimizing SP campaigns."
---

# Amazon SP Ad Architecture

用于根据目标站点、Listing、关键词库和广告数据，创建通用 Sponsored Products 广告架构。

适用于任意 Amazon 站点和任意产品。

---

## 1. Required Inputs

执行前读取：

- Marketplace / 站点
- Listing / ASIN / SKU
- 产品与变体结构
- Purchase Intent / 购买意图
- 关键词库
- 用户指定的广告组数量、每组关键词数量、预算等约束
- 如已有广告：Search Term、Targeting、Placement 数据

关键词库优先复用已有分类：

- 精准核心词
- 长尾词
- 精准否
- 词组否

不要重新创建关键词分类体系。

---

## 2. SP Architecture

完整 SP 架构需判断以下模块：

```text
Sponsored Products
│
├── Manual Keyword
│   ├── Exact
│   ├── Phrase
│   └── Broad
│
├── Automatic
│   ├── Close
│   ├── Loose
│   ├── Substitutes
│   └── Complements
│
├── Manual Product Targeting
│   ├── ASIN
│   └── Category
│
└── Negative
    ├── Negative Exact
    ├── Negative Phrase
    └── Negative Product
```

不要求全部开启，但必须判断是否适合开启。

---

## 3. Architecture Logic

按以下顺序建广告：

```text
Marketplace
↓
Listing / Variant
↓
Purchase Intent
↓
Eligible Keywords / Products
↓
Traffic Role
↓
Targeting Type
↓
Campaign / Ad Group
↓
Bid / Budget
```

优先按购买意图分流，不要只按 Exact / Phrase / Broad 机械分组。

---

## 4. Manual Keyword Rules

### Exact
用途：
- 核心转化
- 已验证高价值关键词
- Auto / Phrase / Broad 回收词

角色：
`Control`

### Phrase
用途：
- 扩展长尾
- 保持较高相关性的搜索探索

角色：
`Expansion`

### Broad
用途：
- 找新搜索词
- 找同义表达
- 新品探索

角色：
`Discovery`

同一个关键词允许进入多个匹配方式，例如：

```text
Keyword A
→ Exact
→ Phrase
→ Broad
```

但必须有不同投放目的。

---

## 5. Automatic Rules

### Close
用途：
- 找高相关 Search Term

回收：
`Search Term → Manual Exact / Phrase`

### Loose
用途：
- 找更宽泛的相关 Search Term

回收：
`Search Term → Exact / Phrase / Negative`

### Substitutes
用途：
- 找同类商品 / 竞品 ASIN

回收：
`ASIN → Manual ASIN Targeting / Negative Product`

### Complements
用途：
- 找关联商品 / 配套商品

回收：
`ASIN → Manual ASIN Targeting / Negative Product`

注意：

- Auto 不使用“每组 5–10 个关键词”规则
- 四个 Auto 类型需要分别观察和调整 Bid

---

## 6. Product Targeting

### ASIN
用于：
- 竞品截流
- 已验证高价值商品流量
- Auto Substitutes / Complements 回收

### Category
用于：
- 商品流量扩展
- 类目测试

预算有限时，通常优先级低于核心 Exact 和高价值 ASIN。

---

## 7. Negative Rules

映射：

```text
精准否 → Negative Exact
词组否 → Negative Phrase
无效 ASIN → Negative Product
```

不要因为 0 Order 就直接否定。

先判断：

- 相关性
- Clicks
- Spend
- Orders
- ACOS
- Listing 是否能承接

---

## 8. Keyword Grouping

Manual Keyword Ad Group 默认：

`5–10 个关键词 / 组`

如果用户指定数量：

优先用户要求。

广告组数量不设上限，不局限于固定数目（如 3 个）。

3 个广告组只是演示示例，不是限制条件。

实际数量由产品、变体、Purchase Intent、关键词库大小和用户约束决定。

关键词过多时按以下顺序拆分：

1. Purchase Intent
2. Listing
3. Match Type
4. Priority

不得为了凑数量加入低相关词。

---

## 9. Listing Eligibility

每个关键词必须明确：

`Eligible Listing`

如果不同 Listing 购买意图不同：

必须分开。

例如：

```text
单规格 Listing
≠
组合装 Listing
```

不能因为产品名称相同就共用全部关键词。

---

## 10. Bid / Budget

如果有真实数据：

优先使用真实数据。

如果没有：

只给 `Initial Test Bid` 建议，不伪装成历史表现。

默认初始逻辑可参考：

```text
Exact >= Phrase >= Broad
```

预算优先给：

```text
已验证高价值流量
>
核心流量
>
探索流量
```

---

## 11. Execution Steps

```text
1. 读取 Marketplace
2. 读取 Listing / ASIN / SKU / Variant
3. 建立 Purchase Intent
4. 读取关键词库
5. 排除精准否 / 词组否 / 不适配词
6. 为关键词分配 Eligible Listing
7. 创建 Exact
8. 创建 Phrase
9. 创建 Broad
10. 创建 Auto Close / Loose / Substitutes / Complements
11. 判断 Manual ASIN / Category
12. 设置 Negative
13. 设置 Bid / Budget
14. 输出完整广告架构
15. 输出 Search Term / ASIN 回收逻辑
```

---

## 12. Output Format

### Campaign Summary

| Campaign | Listing | Targeting | Role | Budget | Bid Strategy |
|---|---|---|---|---:|---|

### Manual Keyword Detail

| Campaign | Ad Group | Listing | Keyword | Match Type | Priority | Bid |
|---|---|---|---|---|---|---:|

### Auto Detail

| Campaign | Listing | Auto Type | Role | Bid | Harvest To |
|---|---|---|---|---:|---|

### Product Targeting

| Campaign | Listing | ASIN / Category | Role | Bid |
|---|---|---|---|---:|

### Negative

| Campaign | Negative Target | Type | Reason |
|---|---|---|---|

---

## 13. Hard Rules

- 不写死产品
- 不写死站点
- 不把不同站点关键词直接共用
- 不跳过 Listing 与 Purchase Intent
- 不只做 Exact / Phrase / Broad，必须同时判断 Auto
- Auto 四类必须分别判断
- 广告组数量不设上限，3 个广告组只是示例，不是限制
- Auto 不使用 5–10 关键词规则
- 同词可跨 Match Type 重复，但必须有明确目的
- 不为凑词数加入低相关词
- 不把精准否 / 词组否放进正向广告
- 不把 Substitutes / Complements 当关键词广告
- 不凭空编造 Bid、Budget、ACOS、转化率
- 已有真实广告数据时，真实数据优先于初始架构

---

## 14. Final Check

交付前确认：

- [ ] Marketplace 正确
- [ ] Listing / Variant 已识别
- [ ] Purchase Intent 已区分
- [ ] Exact / Phrase / Broad 已判断
- [ ] Close / Loose / Substitutes / Complements 已判断
- [ ] ASIN / Category 已判断
- [ ] Negative 已设置
- [ ] Manual 每组关键词数量符合要求
- [ ] 同词重复有明确原因
- [ ] Search Term 回收逻辑正确
- [ ] ASIN 回收逻辑正确
- [ ] 输出可直接用于广告搭建
