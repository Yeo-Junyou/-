# 包裹铃 v1.2.0 · 双店导入和电脑通知

**[下载 Windows 64 位版（约 36 MB）](https://raw.githubusercontent.com/Yeo-Junyou/-/windows-v1.2.0/ParcelBell-Windows-v1.2.0-x64.zip)** · [图文说明](https://github.com/Yeo-Junyou/-/blob/v1.2.0/docs/windows.md) · [源代码](https://github.com/Yeo-Junyou/-/tree/v1.2.0)

1. 关闭旧版窗口，保留旧目录，将 ZIP 全部解压到新文件夹。需要迁移时，请在首次启动前备份旧版 data 目录并复制到新版 ParcelBell 文件夹。
2. 在 ParcelBell 文件夹双击 Manual.cmd。保持窗口开启，把完整的一次性地址复制到本机 Edge 或 Chrome。也可以选择 Start.cmd 尝试自动打开。
3. 关闭检测弹窗，进入「提醒设置 → 开启本次电脑通知」。保持网页和命令窗口运行。刷新或重启后请重新开启。
4. 进入「订单关联 → 导入订单表」，选择 UTF-8 CSV 或粘贴含表头的 Excel 单元格。核对店铺、字段和预览后确认。压缩包内附中文空白模板。
5. 如需核验货叮咚，回到「今日概览 → 平台连接 → 管理 → 检测货叮咚连接」。目录检测不调用业务工具。只有目录明确标记为只读、满足查询条件且用户单独确认后，才可按单店请求一条订单核对字段结构。

本机版按导入或录入的信息计算提醒，状态变化后需要再次导入或手动更新。真实订单自动同步、店铺评分自动读取和手机推送均未启用。请勿公开密钥、报告、登录网址或业务数据。软件在 Linux 上用模拟数据和浏览器进行了测试，尚未在原生 Windows 上测试。

ZIP 的 SHA-256 校验值为 `c49c63bd786c258ed9973298a5011857cb569b05e43ee7c42d2bd5f5f152b1f5`。
