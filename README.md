# PaddleOCR-VL-1.8 for Pot

这个 [Pot](https://github.com/pot-app/pot-desktop) 文字识别插件使用百度飞桨 AI Studio 提供的 [PaddleOCR-VL 在线服务](https://aistudio.baidu.com/paddleocr)。截图识别完成后，Pot 会直接显示模型返回的 Markdown 文本。无需安装 Python 或在本机运行模型。

## 安装与配置

1. 打开 [PaddleOCR 服务页面](https://aistudio.baidu.com/paddleocr)，登录并获取 **Access Token**。
2. 打开 [GitHub Actions 的 Build 页面](https://github.com/cenaia/pot-app-recognize-plugin-paddleVLOCR/actions/workflows/build.yml)，选择最近一次成功的构建。在 **Artifacts** 中下载并解压外层 ZIP，得到 `plugin.com.cenaia.paddleocr_vl.potext`。下载构建产物需要登录 GitHub。
3. 在 Pot 中打开 **服务设置 → 文字识别 → 添加外部插件 → 安装外部插件**，选择这个 `.potext` 文件。保留文件名，无需再解压。
4. 在外部插件列表中选择 **PaddleOCR-VL-1.8**，把令牌粘贴到 **Access Token** 输入框，点击 **保存**。只填写令牌本身，无需加 `Bearer` 前缀。
5. 使用 Pot 的文字识别功能截图，选择 **PaddleOCR-VL-1.8**。如需默认用于截图翻译，将它拖到文字识别服务列表首位。

## 公式格式

插件默认使用 **紧凑** 模式，只清理 Markdown 数学公式里多余的普通空格。例如，`$ \sin x + y \, \mathrm{d} t $` 会变为 `$\sin x+y\,\mathrm{d}t$`。命令和字母之间必要的空格、`\text{...}` 里的文字、`\,` 等间距命令，以及多行公式的换行与对齐标记都会保留。

支持 `$...$`、`$$...$$`、`\(...\)` 和 `\[...\]`。如需保留 API 返回的公式源码，在 Pot 的插件设置中将 **公式格式** 改为 **保留原文** 并保存。

## 识别结果与隐私

- 插件会将截图上传至百度 AI Studio。请确认截图内容适合发送到云端，服务额度和使用条件以服务页面为准。
- 识别语言由模型自动判断。插件提交任务后立即查询进度，等待期间每 5 秒查询一次，约 2 分钟后停止轮询。
- 任务完成后，插件按顺序合并各页的 `markdown.text`，用空行分隔，保留标题、表格和公式等标记。要保留换行，请关闭 Pot 的自动删除换行功能。
- 插件只在提交和查询任务时发送 Access Token。下载 JSONL 结果时不附带令牌，也不会另行下载或保存服务生成的图片。请勿在截图、日志或代码中分享令牌。

## 本地测试与打包

在仓库根目录使用 Node.js 运行离线测试，无需令牌。使用 `zip` 打包时，三个文件须位于压缩包根目录。

```sh
node --test
zip -j plugin.com.cenaia.paddleocr_vl.potext info.json icon.png main.js
```

推送代码后，GitHub Actions 会运行测试并上传插件包。推送版本标签时，还会将插件包附加到对应的 [GitHub Release](https://github.com/cenaia/pot-app-recognize-plugin-paddleVLOCR/releases)。
