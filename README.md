# 包裹铃 v1.1.1 · Windows 64 位版

**[下载修复版（约 36 MB）](https://raw.githubusercontent.com/Yeo-Junyou/-/windows-v1.1.1/ParcelBell-Windows-v1.1.1-x64.zip)** · [图文说明](https://github.com/Yeo-Junyou/-/blob/v1.1.1/docs/windows.md) · [版本源码](https://github.com/Yeo-Junyou/-/tree/v1.1.1)

适用于 Intel 或 AMD 处理器的 Windows 10 / 11。修复了自动打开浏览器被拒绝时出现 `spawn EPERM` 并退出的问题。

1. 如果先前的窗口已出现「Press any key to continue」，按任意键关闭它。旧网址已经失效。请将新版 ZIP 全部解压到新文件夹。
2. 进入解压后的 ParcelBell 文件夹，双击 **Manual.cmd**（可能显示为 Manual）。这个模式请自行打开浏览器。若想尝试自动打开，可改用 Start.cmd。只需运行一个文件。
3. 保持黑色窗口开启。用鼠标拖选以 `http://127.0.0.1:` 开头的完整网址，包括 `#launch=` 和后面的所有字符。在传统命令提示符按回车复制，再到同一台电脑的 Edge 或 Chrome 按 Ctrl + L、Ctrl + V，最后按回车。
4. 只在「货叮咚连接检测」中的「货叮咚 MCP Key」框内粘贴密钥，点「开始只读检测」。请勿分享本机网址、密钥、登录截图或订单。

此版本用于检查货叮咚工具目录。检测不会自动开启真实订单同步或手机推送。已在 Linux 上用打包后的程序和浏览器模拟启动受阻，尚未在原生 Windows 上验证。

ZIP 的 SHA-256 校验值为 `e5afa95b1ddaa5903df8d39468b0b35f8c15bcadd00de6b579ce616f9f56db19`。
