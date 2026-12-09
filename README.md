# Amazon 运营工作台

一个给 Amazon 卖家用的本地工作台。可以在聊天里新增商品、补充资料，再按站点整理关键词、分析竞品、生成 Listing、规划广告和商品图片。

## 安装与启动

准备 Windows 和 Node.js 24.9.0 或以上。在 GitHub 点 **Code → Download ZIP**，解压后，在项目目录打开 PowerShell。

1. 安装依赖。

   ```powershell
   npm ci
   ```

2. 启动示例。

   ```powershell
   .\start-p0.ps1
   ```

打开 PowerShell 输出的本地登录链接，默认端口是 3081。首次看到「开始使用」时，点「关闭」即可先试用示例。进入「数据管理」→「Listing 文案」→「打开文案」，点「保存 HTML」会打开预览，可在预览中下载文件。

## 开始日常运营

第一次接入商品库，需要准备 PostgreSQL、单独交接的商品数据包和自己的 DeepSeek 凭据。 [商品库配置步骤](docs/USER-GUIDE.md#使用商品库和生成能力)

共用商品库配好后，日常用以下命令启动。

```powershell
.\start-p0.ps1 -LocalCatalog
```

进工作台后，先选商品和站点，再点任务卡。要建新商品，可以直接在聊天里说「增加一个斜坡垫产品」，后续再补充资料。 [日常操作指南](docs/USER-GUIDE.md)

## 其他文档

- 需要导入、备份商品库或复跑验收，见 [项目交付说明](docs/DELIVERY.md)。
- 需要接手开发，见 [项目交接](docs/HANDOFF.md) 和 [项目架构](docs/PROJECT-OVERVIEW.md)。
