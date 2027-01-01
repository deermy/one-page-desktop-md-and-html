# 一叶台

本地优先的桌面笔记工具。以 **Markdown** 作为默认存储格式，支持通过可控的 **HTML 小组件** 补充排版，内置 **AI 本地操作入口（零依赖 CLI）**，并可一键导出为 **离线单文件 HTML**。

![一叶台界面预览](docs/screenshot.jpg)

## 设计初衷

通用笔记工具往往需要在几项特性之间取舍：

- 纯 Markdown 编辑器轻量、便于版本管理，但表达双栏布局、指标卡片与流程步骤时依赖手写 HTML，后期维护成本高。
- 云端笔记排版丰富，但数据受限于平台，离线阅读与分发不便。
- 含本地图片的文档在单独转发时，容易出现资源路径失效。

一叶台针对上述问题作出以下取舍：

- **默认保存为 `.md`**：粘贴的图片自动写入同级 `assets/` 目录（基于内容哈希命名防冲突去重），兼容各类 Markdown 编辑器。
- **小组件与笔记解耦**：插入正文的是自带样式的 HTML 片段，支持直接编辑文字、点选子项插删、切换配色及复制；移除组件库定义不会影响既有笔记内容。
- **模板隔离**：目录大纲、待办汇总、页签栏与状态栏归属软件外壳，模板仅承载正文结构与样式。基于模板新建后首次保存须另存为新文件，避免覆盖模板。
- **独立单文件导出**：导出的 `.html` 为无编辑外壳的只读页面，仅内联精简正文样式 `export.css`（约 5.6 KB），自动内联本地图片为 Base64，仅在包含流程图时按需内联 Mermaid；离线即可浏览，图片可通过浏览器右键另存。
- **AI 原生协作（本地 CLI）**：内置零第三方依赖的 `app/ai_cli.py`，统一 UTF-8 JSON 契约，可直接交给 **Antigravity、Claude Code、Codex、Cursor** 等外部 AI Agent 安全读写笔记、检索内容与插入自包含小组件（保护模板不被覆盖，无需安装 `pywebview`）。

## 快速开始

### 方式一：Windows 安装包（推荐，免装 Python）

前往 [Releases](https://github.com/deermy/one-page-desktop-md-and-html/releases/latest) 下载：
- **安装包（推荐）**：`YiYeTai-one-page-desktop-v1.0.0-win-x64-Setup.exe`（自动创建快捷方式与卸载项，免管理员权限，避免 `.zip` 解压后 `.dll` 被锁定）
- **便携版**：`YiYeTai-one-page-desktop-v1.0.0-win-x64.zip`（解压后双击 **`一叶台.exe`** 即可使用，包内已附带 `一叶台.exe.config`）

> 若遇 Windows SmartScreen 拦截提示，点击「更多信息 → 仍要运行」；使用便携版 `.zip` 若仍提示被锁定，右键 `.zip`「属性 → 勾选解除锁定」后再解压。

### 方式二：从源码运行

当前为 **Python + PyWebView**（Windows）：

```bash
pip install pywebview
```

双击 `start.bat`，或在终端执行：

```bash
python app/main.py
```

## 内置小组件

点击右下角 **「＋ 组件」** 即可插入常用组件；其余组件可在 **「更多 → 小组件管理」** 中置顶或调用。

| 组件 | 用途 | 快捷操作 |
|---|---|---|
| 结论高亮卡 | 核心判断与后续动作 | 换色、复制 |
| 风险踩坑卡 | 边界条件与注意事项 | 换色、复制 |
| 双栏对比卡 | 方案并排对比 | 点选卡片插删、自动调列数 |
| 折叠详情块 | 长推导与日志收纳（原生 `<details>`） | 复制 |
| 参数规格表 | 字段、范围与说明 | 点选行插删 |
| 步骤清单卡 | 操作与排查流程 | 点选步骤插删、自动重编号 |
| 关键指标组 | 数量、进度与达成率 | 点选指标插删、自动调列数 |
| 带说明图卡 | 图片占位与图注 | 复制 |

组件定义存放于 `widgets/` 目录，移除时移入 `widgets/.trash/` 回收站，支持随时还原；笔记中已修改的片段亦可直接存回组件库。

## 内置模板

所有内置模板均存放于 `templates/` 目录，新建后首次保存须另存为新文件：

- `空白笔记.html` — 极简空白起始页
- `Notion风格笔记.html` — 通用示例笔记（流程示意、要点对照、待办）
- `会议纪要.md` — 基本信息、议题决策与行动项
- `问题记录.md` — 现象、排查步骤、原因与验证
- `方案对比评审.md` — 背景目标、三方案对比与风险预案
- `每周工作周报.md` — 本周完成、进行中、风险与下周计划

## 主要功能

- **实时 Markdown 编辑体验**：支持行首触发（`#`–`###### `、`> `、`- / * / + `、`1. `、`- [ ] `、`---`、```` ```lang ````、`$$`）、行内转换（`**粗体**`、`*斜体*`、`~~删除线~~`、`` `代码` ``、`==高亮==`）及选区符号自动包裹，全程避开中文输入法组合态。
- **跨工具兼容的干净 `.md` 头部**：保存 `.md` 时直接以 `# 标题` 开头，日期与状态写入隐藏注释 `<!-- yyt-meta: ... -->`，在其他 Markdown 软件中打开不出现杂乱 YAML 代码块；同时兼容读取旧版 YAML front matter。
- **代码高亮与数学公式**：内置零依赖单遍代码语法高亮（支持 JS/TS、Python、Rust、Go、SQL、Shell、C/C++/Java、CSS、HTML、YAML、JSON），悬停代码块可查看语言、一键复制或快速删除（带 6 秒撤销）；`$...$` / `$$...$$` 支持 KaTeX 优先与零依赖 LaTeX 回退渲染。
- **源码模式与智能粘贴**：支持 `Ctrl+E` 在所见即所得与 Markdown 源码之间无缝切换；粘贴含 Markdown 特征的纯文本时自动转换渲染（`Ctrl+Shift+V` 可粘贴纯文本）。
- **斜杠命令、层级菜单与表格增强**：行首输入 `/` 快速插入基础块或小组件；右侧悬浮栏（垂直居中、支持收起为 `‹ 排版`）与划词悬浮窗（紧贴选区开头）均提供可展开的 **`层级 ▾`**（`正文 / H1–H5`）；普通表格支持悬浮增删行列、列对齐与 `Tab` / `Shift+Tab` 跳格。
- **回退 / 前进与目录联动**：顶栏左上角提供 `↶ / ↷` 按钮（最多 10 步回退与前进）；左侧目录支持单独收起任意子章节、一键「收起目录 / 展开目录」，光标所在行左侧实时显示当前层级徽章并唯一高亮对应章节。
- **文档内查找与替换**：`Ctrl+F` / `Ctrl+H` 基于 CSS Custom Highlight API 高亮（不污染保存的 HTML/MD），支持大小写敏感与防抖匹配。
- **沉浸式写作与自适应排版**：支持专注模式、打字机模式、正文宽度（560–1400px / 全宽）与 **正文字号**（`10px–26px`，含标题 `em` 等比缩放，默认按屏幕分辨率与正文宽度自动计算）；针对小屏、窄分屏自动收起左右面板，针对 2K/4K 屏自动放大界面控件。
- **可配置自动保存**：在「更多 → 自动保存间隔」中选择 **即时 / 5秒 / 30秒 / 1分 / 关闭**；对已绑定本地文件的笔记自动静默落盘，重启不再反复误报未保存。
- **多页签与会话恢复**：仅在打开多篇笔记时显示页签栏；重启后带路径的未修改页签自动重新从磁盘读取最新内容，无会话时回退恢复最近草稿。
- **按需加载与轻量化**：Mermaid（约 3.5 MB）仅在包含或插入流程图时动态加载并结合 `IntersectionObserver` 可视区渲染；桌面窗口与任务栏使用专属「一叶台」图标（`app/app.ico` / `app/app.png`）。

## AI 本地操作入口（可直连外部 AI Agent）

内置零第三方依赖（无需 `pywebview`）的命令行入口 [`app/ai_cli.py`](app/ai_cli.py)，所有命令统一输出 UTF-8 JSON `{ "ok", "data", "error" }`，方便 **Antigravity / Claude Code / Codex / Cursor** 或自动化脚本直接操作一叶台笔记库：

- **读写安全**：原子写入、禁止覆盖 `templates/` 模板、小组件 HTML 输出前自动净化。
- **即插即用**：支持读取/创建/追加 `.md`、关键词检索（自动跳过隐藏与缓存目录）、按锚点行插入自包含 `<!-- widget:... -->` 片段。

```bash
# 1. 查看路径、命令清单与可用小组件
python app/ai_cli.py info
python app/ai_cli.py widgets list

# 2. 检索笔记并按锚点插入结论高亮卡
python app/ai_cli.py note search "关键字" --dir "D:\notes"
python app/ai_cli.py note insert-widget "D:\notes\demo.md" callout-card --anchor "## 结论"
```

完整命令与参数见 [AI_CLI.md](AI_CLI.md)。

## 快捷键

| 快捷键 | 说明 |
|---|---|
| `Ctrl+K` | 查找笔记 / 插入内容 / 执行命令 |
| `Ctrl+S` | 保存当前笔记（默认 `.md`） |
| `Ctrl+Shift+S` | 另存为离线单文件 `.html` |
| `Ctrl+E` | 切换所见即所得 / Markdown 源码模式 |
| `Ctrl+F` / `Ctrl+H` | 文档内查找 / 替换 |
| `Ctrl+Shift+V` | 粘贴纯文本（跳过 Markdown 智能识别） |
| `Ctrl+/` | 显隐左侧边栏 |
| `Alt+1 ~ 5` | 设置为 H1 ~ H5 |
| `/`（行首） | 打开斜杠插入菜单（含小组件） |
| `Esc` | 关闭弹窗、查找条或图片预览 |

## 回归测试

```bash
python -m unittest discover -s tests -v
```

覆盖后端 `html.parser` 净化绕过防护、`templates/` 只读拦截、AI CLI 检索、Markdown 标题去重与零宽空格清理。

## 目录结构

```text
app/
  app.png            # 应用图标（256x256 透明圆角 PNG，favicon）
  app.ico            # Windows 窗口与任务栏多尺寸图标
  main.py            # PyWebView 宿主与本地文件、模板、组件接口
  note_core.py       # 共享核心（原子写入、html.parser 净化、小组件解析）
  ai_cli.py          # 零依赖 AI 本地 CLI 操作入口（JSON 契约）
  ui/                # 前端界面与模块
    index.html       # 统一外壳
    app.css          # 桌面端暖纸视觉系统与全分辨率响应式样式
    export.css       # 离线单文件导出正文子集 CSS（~5.6 KB）
    app.js           # 主控与多页签/会话调度
    markdown.js      # Markdown / Widget 双向无损解析
    code_highlight.js# 零依赖离线代码语法高亮
    math_render.js   # 数学公式渲染（KaTeX 优先 + 零依赖回退）
    history.js       # 10 步回退 / 前进历史栈
    live_input.js    # 实时输入触发、块级键盘语义与选区包裹
    editor_extras.js # 斜杠命令 / 查找替换 / 表格工具条 / 代码复制与删除
    mermaid_block.js # Mermaid 按需动态加载与可视区懒渲染
    widgets_panel.js # 悬浮小组件面板、管理弹窗与回收站
    dialogs.js       # 非阻塞提示条与弹窗交互
    utils.js         # 工具函数、DOM 净化与图片内容哈希命名
    bridge.js        # window.NoteHost 适配层
  vendor/            # 离线 Mermaid 公共副本（按需加载）
templates/           # 内置模板目录（6 个通用模板）
widgets/             # 独立小组件库（.trash/ 为回收站）
data/                # 本地配置、最近打开、会话、草稿（已忽略）
tests/               # 自动化回归测试
AI_CLI.md            # AI 本地 CLI 使用说明
```
