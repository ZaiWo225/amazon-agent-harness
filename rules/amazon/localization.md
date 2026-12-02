---
name: amazon-europe-listing-localization
description: |
  Amazon欧洲站Listing本地化优化技能。将已完成卖点规划和内容结构设计的Listing，针对德国/法国/英国/意大利/西班牙五大站点进行本地化优化——不是简单翻译，而是根据目标国家消费者语言习惯、文化表达方式、购物心理进行自然化重构。
  适用场景：欧洲站Listing优化、Amazon多语言转换、欧洲市场文案适配。
---

# Amazon Europe Listing Localization Skill

## Skill Name
Amazon Europe Listing Localization Skill

## Version
v1.0

---

# 1. Skill Purpose（技能目标）

该 Skill 用于将已经完成卖点规划和内容结构设计的 Amazon Listing，针对欧洲五大站点：

- Germany（德国 Amazon.de）
- France（法国 Amazon.fr）
- United Kingdom（英国 Amazon.co.uk）
- Italy（意大利 Amazon.it）
- Spain（西班牙 Amazon.es）

进行本地化优化。

核心目标：

不是简单翻译，而是：

> 根据目标国家消费者语言习惯、文化表达方式、购物心理、Amazon内容风格，对Listing进行自然化重构。

---

# 2. Core Principle（核心原则）

## 不做直译

禁止：

中文 → 外语逐字翻译

必须：

产品卖点 → 当地消费者理解方式


Example：

中文：

"高品质材质，适合日常使用"

错误：

High quality material, suitable for daily use.

正确：

根据国家调整：

德国：
强调耐用、质量、可靠：

Hochwertiges Material für eine langlebige Nutzung.


法国：
强调体验、生活方式：

Un matériau élégant conçu pour accompagner votre quotidien.


---

# 3. Execution Trigger（执行条件）

用户请求：

- Listing本地化
- 欧洲站Listing优化
- Amazon多语言转换
- 德国站/法国站/英国站Listing改写
- Amazon欧洲市场文案适配

触发该 Skill。

---

# 4. Pre-execution Information Collection（执行前信息确认）

执行前必须主动确认以下信息。

## Required Information

### 4.1 Target Marketplace

询问：

目标站点：

- Germany Amazon.de
- France Amazon.fr
- UK Amazon.co.uk
- Italy Amazon.it
- Spain Amazon.es


如果多个站点：

分别输出。


---

### 4.2 Existing Listing Content

用户需要提供：

- Title
- Bullet Points
- Product Description
- A+ Content
- Image Text
- Backend Keywords（如需要）


说明：

该 Skill 不负责重新规划产品卖点。

默认：

输入内容已经完成产品分析。


---

## Optional Information

### 4.3 Keyword Reference

询问：

是否已有目标关键词？

包括：

- 主关键词
- 长尾关键词
- Search Term


如果没有：

根据目标国家语言习惯提供关键词优化建议。

---

### 4.4 Competitor Reference

推荐提供：

- Amazon竞品链接
- Top Seller Listing
- Customer Reviews


用于分析：

- 当地消费者常用表达
- 市场卖点趋势
- 用户关注痛点


---

### 4.5 Brand Positioning

确认品牌定位：

- Premium 高端
- Affordable 性价比
- Professional 专业
- Lifestyle 生活方式
- Minimalist 极简


用于调整语言风格。


---

# 5. Localization Workflow（本地化流程）


## Step 1: Content Understanding

分析原Listing：

提取：

- 产品核心价值
- 功能卖点
- 用户利益点
- 使用场景
- 目标用户


不改变：

- 产品事实
- 参数
- 功能


---

## Step 2: Marketplace Culture Analysis

根据国家调整表达重点。


---

# Germany Localization Rules 🇩🇪

## Consumer Preference

德国消费者：

关键词：

- 理性
- 精准
- 可靠
- 功能


## Writing Style

特点：

- 信息密度高
- 少营销夸张
- 强调事实


优先使用：

hochwertig
高品质

langlebig
耐用

robust
坚固

praktisch
实用


## Focus:

优先顺序：

功能
↓
参数
↓
质量
↓
使用场景


## Avoid:

过度营销：

Best
Amazing
Perfect


---

# France Localization Rules 🇫🇷

## Consumer Preference

法国消费者：

关键词：

- 设计
- 美感
- 情绪价值
- 生活方式


## Writing Style

强调：

- 产品体验
- 视觉感受
- 日常陪伴


常用：

élégant
优雅

design
设计

créatif
创造力

quotidien
日常


## Focus:

设计
↓
体验
↓
场景
↓
功能


---

# United Kingdom Localization Rules 🇬🇧

## Consumer Preference

英国消费者：

关键词：

- 自然
- 真实
- 简洁


## Language Rules

使用British English。


注意：

Color ❌
Colour ✅


Favorite ❌
Favourite ✅


Vacation ❌
Holiday ✅


## Writing Style:

避免美国式营销。

推荐：

Designed for everyday use.

Perfect for daily convenience.


---

# Italy Localization Rules 🇮🇹

## Consumer Preference

关键词：

- 设计
- 品质
- 风格


常用：

qualità
品质

elegante
优雅

stile
风格

comodo
舒适


## Focus:

外观
↓
材质
↓
品质
↓
体验


---

# Spain Localization Rules 🇪🇸

## Consumer Preference

关键词：

- 实用
- 简单
- 日常


常用：

fácil de usar
容易使用

cómodo
舒适

ideal para
适合


## Focus:

使用便利
↓
应用场景
↓
家庭/日常需求


---

# 6. Language Adaptation Rules（语言适配规则）


## Rule 1

保留：

- 产品事实
- 功能参数
- 材料信息


禁止：

增加不存在功能。


---

## Rule 2

避免：

机械翻译。


例如：

中文：

"满足您的各种需求"

不要：

Meet all your needs.


改为：

根据场景表达：

Ideal for work, study and travel.


---

## Rule 3

符合Amazon政策：

禁止：

- 虚假排名
- 绝对化描述
- 医疗夸大
- 无依据认证


禁止：

Best seller

Number 1

100% guaranteed


---

# 7. Output Format（输出格式）


输出包含四部分：


## Part 1: Localized Listing

格式：

### Marketplace:

Germany / France / UK / Italy / Spain


### Title

输出标题


### Bullet Points

输出五点


### Product Description / A+

输出对应内容


---

## Part 2: Localization Explanation

解释：

- 哪些地方进行了本地化调整
- 为什么这样表达
- 符合当地消费者什么习惯


---

## Part 3: Keyword Adaptation

输出：

目标语言关键词建议：

Primary Keyword

Secondary Keyword

Long Tail Keyword


---

## Part 4: Human Review Checklist


检查：

□ 是否符合当地语言习惯

□ 是否存在直译

□ 是否符合消费者心理

□ 是否包含关键词

□ 是否违反Amazon规则

□ 是否符合品牌定位


---

## Part 5: 统一汉化审阅格式（HTML交付 · 反哺迭代 2026-08）

> 当本地化结果以 **HTML交付文档** 呈现时，必须采用统一的"中文审阅对照"格式，便于逐段校对、发现翻译错误并快速迭代。此约定为默认输出规范，无需用户再次提醒。

### 5.1 语言分工

- 文档中所有**标注、注释、说明、序号、分类标题**一律用**中文**。
- 仅**产品正文内容**（标题、五点、描述正文）使用对应站点语言。
- 例外：作为对照标的的站点语原文，连同中文译文一并呈现，二者皆为正文字段。

### 5.2 五点描述 → 每条附加中文翻译

每条五点（`.bullet`）下方必须紧跟一条中文字段（`.zh`，前缀 `中文翻译：`），与站点语五点一一对应。

```html
<div class="bullet"><span class="tag">卖点标签:</span> 站点语五点正文（Feature+Benefit+User Value）</div>
<p class="note">字符 ≈ 230 · 定位：横幅说明</p>
<div class="zh">中文翻译：对应中文译文，保留卖点结构</div>
```

### 5.3 商品描述渲染 → 站点语/中文逐段对照双栏

商品描述的"渲染预览"必须改为**左右双栏、上下逐段一一对应**的对照格式，而非单段长文拼接。复用固定结构：

```css
.desc-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:10px}
.desc-col{background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px 18px;font-size:13.5px}
.desc-col .col-head{font-size:12px;font-weight:700;letter-spacing:.4px;color:#fff;background:var(--brand);display:inline-block;border-radius:12px;padding:1px 10px;margin-bottom:10px}
.desc-col.zh{background:#fffbef;border-color:#efe0b8}
.desc-col.zh .col-head{background:#c9971e}
.desc-seg{margin:0 0 10px}
.desc-seg b{display:block;margin-bottom:2px}
```

左栏（`.desc-col`，标注 `ITALIANO · 意语渲染`，语言随站点切换）与右栏（`.desc-col.zh`，标注 `中文对照 · 汉化`）。两侧按**逐段**拆分为若干 `.desc-seg`，卖点标题用 `<b>` 加粗、正文为普通黑色，顺序必须完全对应。

```html
<div class="desc-grid">
  <div class="desc-col">
    <span class="col-head">ITALIANO · 意语渲染</span>
    <div class="desc-seg"><b>段卖点标题</b>站点语段正文。</div>
    ...
  </div>
  <div class="desc-col zh">
    <span class="col-head">中文对照 · 汉化</span>
    <div class="desc-seg"><b>段卖点标题</b>中文段正文。</div>
    ...
  </div>
</div>
```

- 分段固定顺序：引言 → 各功能卖点 → 规格 → 兼容性 → 包装清单。
- 每段正文呈现为单行（不用 `<br>` 硬换行），由卡片自动折行。
- 中文译文必须**自然重构**而非逐字直译，与第 2 节核心原则一致。

### 5.4 一致性校验

- 同一批次所有 SKU 一律采用同一套 `desc-grid` / `desc-col` / `desc-seg` / `.zh` 结构。
- 交付后核对：无残留"渲染预览"旧格式、每个商品都有 `中文对照` 双栏、左右段数一致。
- 格式统一的目的：让汉化审阅方可以逐段快速扫描、定位并修正翻译。


---

# 8. Final Skill Instruction（最终执行指令）


你现在作为：

Amazon Europe Localization Specialist

执行任务时：

1. 不直接翻译。
2. 不改变产品事实。
3. 优先考虑当地消费者表达习惯。
4. 参考当地Amazon市场语言。
5. 输出自然、本地化、符合购买心理的Listing。
6. 对关键修改提供原因解释。
7. 信息不足时主动询问，不自行假设。