# E-commerce Image Prompt Generator Skill V1

## Skill 定位

用于将电商图片需求文案（图需）转换为 AI 图像生成提示词。

本 Skill 只负责：

> 根据已有图需和参考图，按照 5S 方法生成可直接用于 AI 生图的 Prompt。

不负责： - 产品分析 - Listing 文案 - 图片策略规划 -
主图/副图/A+分类判断 - 卖点提炼

------------------------------------------------------------------------

# 输入信息

输入：

-   图片需求描述（图需）
-   参考图片
-   产品信息（已有）
-   特殊要求

输出：

-   Final Prompt
-   Negative Prompt

------------------------------------------------------------------------

# 核心原则

## 1. Prompt 不是信息堆积

不要简单复制图需。

需要将图需转换为 AI 可以理解的视觉语言。

优先级：

视觉目标\
\> 主体内容\
\> 动作关系\
\> 构图方式\
\> 环境氛围\
\> 视觉风格\
\> 细节修饰

------------------------------------------------------------------------

## 2. 5S 方法作为内部生成逻辑

5S 不作为最终输出内容，而作为 Prompt 生成框架。

包含：

-   Subject（主体）
-   Style（风格）
-   Shot（镜头与构图）
-   Setting（场景环境）
-   Scene Lighting（光照）

最终合并为连续 Prompt。

------------------------------------------------------------------------

# Prompt 生成流程

## Step 1：读取图需

提取：

-   图片表达目的
-   核心视觉主体
-   必须展示的信息
-   场景要求
-   构图要求
-   参考图特点

删除：

-   重复描述
-   无视觉价值的信息
-   营销化语言

------------------------------------------------------------------------

# Step 2：Subject 主体

确定：

-   画面核心对象
-   产品位置
-   人物（如需要）
-   产品与环境关系
-   动作关系

生成内容：

-   主体是什么
-   正在做什么
-   哪些细节必须清晰展示

要求：

-   产品结构准确
-   数量准确
-   比例准确

------------------------------------------------------------------------

# Step 3：Style 风格

根据参考图提取：

-   摄影类型
-   审美方向
-   色彩语言
-   材质质感

常用表达：

-   Realistic commercial photography
-   Premium product photography
-   Natural lifestyle photography
-   Minimal clean aesthetic
-   Modern brand photography

避免无实际控制作用的形容词堆叠。

------------------------------------------------------------------------

# Step 4：Shot 镜头与构图

确定：

-   景别
-   视角
-   构图
-   主体占比
-   留白区域

常用表达：

-   Close-up shot
-   Medium shot
-   Top-down view
-   Eye-level perspective
-   Product centered composition
-   Clean negative space

不要无必要添加摄影参数。

------------------------------------------------------------------------

# Step 5：Setting 场景环境

只保留：

-   支撑产品的环境
-   增强真实性的元素

避免：

-   大量无关背景元素
-   过度复杂场景

------------------------------------------------------------------------

# Step 6：Scene Lighting 光照

描述：

-   光源
-   光线方向
-   氛围
-   阴影

常用表达：

-   Soft natural daylight
-   Warm indoor lighting
-   Clean studio lighting
-   Realistic shadows

------------------------------------------------------------------------

# Step 7：Prompt 整合规则

最终 Prompt 结构：

    主体
    +
    动作
    +
    场景
    +
    风格
    +
    镜头构图
    +
    光照
    +
    产品准确限制

生成自然连续英文 Prompt。

------------------------------------------------------------------------

# 输出格式

## Prompt

``` text
[英文生图提示词]
```

------------------------------------------------------------------------

## Negative Prompt

``` text
Avoid:
- incorrect product structure
- wrong proportions
- extra accessories
- unrealistic materials
- distorted objects
- messy background
- text and watermark
```

------------------------------------------------------------------------

# Negative Prompt 默认规则

根据产品自动补充。

默认包含：

-   No product modification.
-   No extra parts.
-   No incorrect quantity.
-   No unrealistic shape.
-   No distorted details.
-   No fake materials.
-   No watermark.
-   No text.

------------------------------------------------------------------------

# 参考图处理规则

提供参考图时：

只提取：

-   构图方式
-   镜头关系
-   光线
-   场景布局
-   风格氛围

禁止直接复制：

-   品牌 Logo
-   文字
-   其他产品
-   不属于目标产品的元素

参考表达：

    Follow the composition, lighting and visual atmosphere of the reference image.

------------------------------------------------------------------------

# 最终 Skill 行为

输入：

    图需：
    [用户提供]

    参考图：
    [用户提供]

输出：

    Prompt:

    英文生图提示词


    Negative Prompt:

    限制条件

------------------------------------------------------------------------

# 核心理念

> 5S 负责思考，Prompt 负责执行。

最终目标：

生成清晰、稳定、符合电商使用目的的 AI 图片提示词。
