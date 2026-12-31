# 一叶台 AI 本地 CLI 操作入口 (`app/ai_cli.py`)

零第三方依赖（无需 `pywebview`），供外部 AI Agent（Antigravity、Claude Code、Codex、Cursor）或自动化脚本直接调用。

所有命令统一输出 UTF-8 JSON，与桌面端 `window.NoteHost` 契约一致：

```json
{ "ok": true, "data": { ... }, "error": null }
```

失败时返回非 0 退出码，且 `ok: false`：

```json
{ "ok": false, "data": null, "error": { "code": "ERR_...", "message": "..." } }
```

## 安全约束

- **硬拒绝写入 `templates/`**（返回 `ERR_TEMPLATE_READONLY`）。
- **原子写入**：先写同目录临时文件再 `os.replace`，避免半截文件损坏。
- **小组件净化**：输出和插入的 HTML 均剥离 `<script>` / `<iframe>` / `on*` / `javascript:` 等危险内容。
- **自包含片段**：`insert-widget` / `widgets wrap` 自动生成 `<!-- widget:id=...;ver=...;inst=... --> ... <!-- /widget -->`。

## 常用命令

```bash
# 查看项目路径与可用命令
python app/ai_cli.py info

# 列出最近打开的笔记 / 只读模板 / 小组件
python app/ai_cli.py recent
python app/ai_cli.py templates list
python app/ai_cli.py widgets list
python app/ai_cli.py widgets show callout-card

# 生成可粘贴到 .md 的自包含小组件片段
python app/ai_cli.py widgets wrap dual-column

# 注册自定义小组件到 widgets/ 组件库（自动净化 HTML，可选 --pinned 置顶到悬浮栏）
python app/ai_cli.py widgets create ai-summary --name "AI 摘要卡" --category "强调" --pinned --html "<div style='padding:12px;border-left:3px solid #1F5FAF;'>摘要内容</div>"

# 读取笔记
python app/ai_cli.py note read "D:\notes\demo.md"

# 创建笔记（自动补齐 YAML front matter 和 # 标题；覆写需显式加 --overwrite）
python app/ai_cli.py note write "D:\notes\demo.md" --title "设计方案" --content "正文内容..."

# 从文件或 stdin 写入 / 追加内容
python app/ai_cli.py note append "D:\notes\demo.md" --content "## 补充说明\n\n这里是新增段落。"

# 插入库中小组件（默认追加到末尾，也可通过 --anchor 插入到指定标题/行之后）
python app/ai_cli.py note insert-widget "D:\notes\demo.md" callout-card --anchor "## 核心结论"

# 直接插入一次性自定义自包含小组件（无需先注册进 widgets/，自动净化并包裹边界标记）
python app/ai_cli.py note insert-widget "D:\notes\demo.md" custom-tip --anchor "## 核心结论" --html "<div>自定义 HTML 内容</div>"

# 检索最近笔记（或指定目录）
python app/ai_cli.py note search "Mermaid"
python app/ai_cli.py note search "Mermaid" --dir "D:\notes" --limit 10
```
