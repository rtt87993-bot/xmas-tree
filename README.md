# Grand Luxury Tree · 定制版

手势控制的 3D 粒子圣诞树：上传照片，挥挥手，粒子聚成树、散开成星云。

- 在线体验：<https://rtt87993-bot.github.io/xmas-tree/?c=demo>
  （一定要带 `?c=demo`；直接打开根目录是没有照片的空树）
- 演示模式：`?demo=1`（自动循环、隐藏 UI，适合录屏和投大屏）
- 画质指定：`?quality=high|medium|low`

## 本地预览

不要双击 `index.html`（`file://` 下 ES Modules 和摄像头都会失效）。起一个本地服务：

```powershell
node serve.mjs 8000
# 或 VS Code 装 Live Server 插件，右键 index.html → Open with Live Server
```

## 换成自己的照片

把照片放进 `images/`，再建 `images/manifest.json`：

```json
["photo-01.jpg", "photo-02.jpg"]
```

参考 `images/manifest.example.json`。也可以直接在页面上点 `Select Files` 选图，照片只在浏览器本地处理，不会上传到任何服务器。

## 定制入口

| 想改什么 | 改哪里 |
| --- | --- |
| 标题 / 分享卡片 | `index.html` 的 `<title>` 与 `og:*` |
| 主标题文字 | `index.html` 的 `<h1>` |
| 配色、粒子数、手势阈值 | `js/config.js` |
| 导出图标题 / 水印 | `js/capture.js` 的 `TITLE` / `WATERMARK` |

## 每单定制（`?c=<订单号>`）

代码只存一份，每单只加一个 `clients/<订单号>/` 目录：

```
clients/demo/
  data.json      { "title": "…", "subtitle": "…", "photos": ["p1.jpg"] }
  p1.jpg …
```

访问 `?c=demo` 即加载该目录的标题和照片；不带参数时是默认模板。

生成一单：

```powershell
.\tools\new-order.ps1 -To "小雨" -Subtitle "在一起的第 3 年" -Photos "D:\订单\小雨\*.jpg"
```

它会建目录、把照片压到长边 900 转 JPEG、写好 `data.json`，并打印交付链接。详见仓库外的 `ORDER.md`。

## 许可与致谢

本项目基于开源项目 **Grand Luxury Tree**（作者 Pan Wang，MIT License）二次开发与定制。
原始版权声明与许可全文保留在 [LICENSE](LICENSE) 中，按其要求随本作品一并提供。

Three.js（MIT）、MediaPipe Tasks Vision（Apache-2.0）版权归各自作者所有。
