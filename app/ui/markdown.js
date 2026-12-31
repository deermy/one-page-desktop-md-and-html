/**
 * Markdown <-> HTML 双向转换与自包含小组件片段封装模块（P0-1 / P0-2 增强版）
 * 依赖：window.YYTUtils（先于本文件加载）
 */
(function () {
  "use strict";

  const { escapeHtml, sanitizeHtml } = window.YYTUtils;

  function widgetCustomButtonsHtml(wid) {
    if (wid === "step-timeline") {
      return '<button type="button" data-wgt="add-item" title="在当前选中步骤后插入（未选中则追加到末尾）">＋ 步骤</button><button type="button" data-wgt="remove-item" title="删除当前选中步骤（未选中则删最后一步）">－ 步骤</button>';
    }
    if (wid === "kv-spec-table") {
      return '<button type="button" data-wgt="add-item" title="在当前选中行后插入（未选中则追加到末尾）">＋ 行</button><button type="button" data-wgt="remove-item" title="删除当前选中行（未选中则删最后一行）">－ 行</button>';
    }
    if (wid === "dual-column") {
      return '<button type="button" data-wgt="add-item" title="在当前选中卡片后插入（未选中则追加到末尾）">＋ 卡片</button><button type="button" data-wgt="remove-item" title="删除当前选中卡片（未选中则删最后一张）">－ 卡片</button>';
    }
    if (wid === "metric-strip") {
      return '<button type="button" data-wgt="add-item" title="在当前选中指标后插入（未选中则追加到末尾）">＋ 指标</button><button type="button" data-wgt="remove-item" title="删除当前选中指标（未选中则删最后一项）">－ 指标</button>';
    }
    if (wid === "callout-card" || wid === "risk-warning") {
      return '<button type="button" data-wgt="cycle-color" title="切换蓝墨 / 铜色 / 墨绿 / 朱红主题色">换色</button>';
    }
    return "";
  }

  function buildWidgetInstanceHtml(wid, ver, inst, innerHtml) {
    const safeInner = sanitizeHtml(innerHtml || "");
    const customBtns = widgetCustomButtonsHtml(wid);
    return (
      `<div class="widget-instance" contenteditable="false" data-widget-id="${escapeHtml(wid)}" data-widget-ver="${escapeHtml(String(ver))}" data-widget-inst="${escapeHtml(inst)}">` +
        `<div class="widget-toolbar">` +
          `<span class="widget-tag" title="可直接点击内容编辑文字；需调整布局或 HTML 时点「编辑源码」">组件 · ${escapeHtml(wid)}</span>` +
          customBtns +
          `<button type="button" data-wgt="dup" title="在下方复制一份当前组件">复制</button>` +
          `<button type="button" data-wgt="toggle" title="展开/收起 HTML 源码（Ctrl+Enter 应用）">编辑源码</button>` +
          `<button type="button" data-wgt="apply" title="应用源码改动并收起 (Ctrl+Enter)">应用</button>` +
          `<button type="button" data-wgt="save-widget" title="将此片段存回小组件库">存为组件</button>` +
          `<button type="button" class="del" data-wgt="del">删除片段</button>` +
        `</div>` +
        `<div class="widget-preview" contenteditable="true" spellcheck="false">${safeInner}</div>` +
        `<textarea class="widget-source" spellcheck="false">${escapeHtml(safeInner)}</textarea>` +
      `</div>`
    );
  }

  function buildCodeBlockHtml(codeText, lang) {
    const safeLang = (lang || "").trim().toLowerCase().replace(/[^a-z0-9_+#.-]/g, "");
    const langAttr = safeLang ? ` data-lang="${escapeHtml(safeLang)}"` : "";
    const clsAttr = safeLang ? ` class="language-${escapeHtml(safeLang)}"` : "";
    return `<pre${langAttr}><code${clsAttr}>${escapeHtml(codeText)}</code></pre>`;
  }

  function buildMermaidBlockHtml(codeText) {
    return (
      `<div class="mermaid-block" contenteditable="false"><div class="mermaid-toolbar">` +
      `<button type="button" data-mmd="toggle">编辑源码</button>` +
      `<button type="button" data-mmd="render">渲染</button>` +
      `<button type="button" class="del" data-mmd="del">删除</button></div>` +
      `<div class="mermaid-preview"></div>` +
      `<textarea class="mermaid-source" spellcheck="false">${escapeHtml(codeText)}</textarea>` +
      `<div class="mermaid-error"></div></div>`
    );
  }

  function buildMathBlockHtml(texText) {
    return `<div class="math-block" data-tex="${escapeHtml(texText.trim())}" contenteditable="false"><span class="math-label">LaTeX</span><code class="math-tex">${escapeHtml(texText.trim())}</code></div>`;
  }

  function isVisibleHighlightColor(val) {
    const v = (val || "").trim().toLowerCase();
    if (!v) return false;
    if (["transparent", "none", "inherit", "initial", "unset"].includes(v)) return false;
    if (/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/.test(v)) return false;
    return true;
  }

  function inlineHtmlToMd(node, resolveImage) {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent || "").replace(/\u200B/g, "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const tag = node.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (tag === "img") {
      const rawSrc = node.getAttribute("src") || "";
      if (!rawSrc) return "";
      const alt = node.getAttribute("alt") || "";
      const src = typeof resolveImage === "function" ? resolveImage(rawSrc) : rawSrc;
      return `![${alt}](${src})`;
    }
    if (node.classList && node.classList.contains("math-inline")) {
      const tex = node.getAttribute("data-tex") || node.textContent || "";
      return tex ? `$${tex}$` : "";
    }
    const inner = Array.from(node.childNodes).map((c) => inlineHtmlToMd(c, resolveImage)).join("");
    if (tag === "code") {
      const ticks = inner.includes("`") ? "``" : "`";
      return `${ticks}${inner}${ticks}`;
    }
    if (tag === "a") return `[${inner}](${node.getAttribute("href") || ""})`;
    if (!inner) return "";
    if (tag === "b" || tag === "strong") return `**${inner}**`;
    if (tag === "i" || tag === "em") return `*${inner}*`;
    if (tag === "u") return `<u>${inner}</u>`;
    if (tag === "s" || tag === "del" || tag === "strike") return `~~${inner}~~`;
    if (tag === "mark") return `<mark>${inner}</mark>`;
    if (tag === "span" || tag === "font") {
      let out = inner;
      const st = node.style;
      if (st) {
        const fw = (st.fontWeight || "").toLowerCase();
        if (fw === "bold" || fw === "bolder" || parseInt(fw, 10) >= 600) {
          out = `**${out}**`;
        }
        if ((st.fontStyle || "").toLowerCase() === "italic") {
          out = `*${out}*`;
        }
        const td = (st.textDecorationLine || st.textDecoration || "").toLowerCase();
        if (td.includes("line-through")) {
          out = `~~${out}~~`;
        }
        if (td.includes("underline")) {
          out = `<u>${out}</u>`;
        }
        if (isVisibleHighlightColor(st.backgroundColor)) {
          out = `<mark>${out}</mark>`;
        }
      }
      return out;
    }
    return inner;
  }

  function mdInlineToHtml(s) {
    const tokens = [];
    const saveToken = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000YYT_TOK_${idx}\u0000`;
    };

    let str = String(s || "");

    // 1. 保护反引号行内代码（支持 `` 嵌套单反引号）
    str = str.replace(/(``[^`]+``|`[^`]+`)/g, (m) => {
      const code = m.startsWith("``") ? m.slice(2, -2) : m.slice(1, -1);
      return saveToken(`<code>${escapeHtml(code)}</code>`);
    });

    // 2. 保护转义字符（\* \_ \` \\ \~ \[ \] \$）
    str = str.replace(/\\([\\`*_~[\]$<>{}()])/g, (_, ch) => saveToken(escapeHtml(ch)));

    // 3. 保护行内数学公式 $...$
    str = str.replace(/\$([^\n$]+?)\$/g, (_, tex) => {
      const t = tex.trim();
      if (!t) return `$${tex}$`;
      return saveToken(`<span class="math-inline" data-tex="${escapeHtml(t)}">${escapeHtml(t)}</span>`);
    });

    // 4. 转义其余文本后再做行内语法转换
    str = escapeHtml(str)
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<figure class="img-block" contenteditable="false"><img loading="lazy" decoding="async" src="$2" style="width:85%;" alt="$1" /><figcaption contenteditable="true">$1</figcaption></figure>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/(^|[^A-Za-z0-9])_([^_\n]+)_(?=$|[^A-Za-z0-9])/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<s>$1</s>")
      .replace(/==([^=\n]+)==/g, "<mark>$1</mark>")
      .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/gi, "<u>$1</u>")
      .replace(/&lt;mark&gt;([\s\S]*?)&lt;\/mark&gt;/gi, "<mark>$1</mark>");

    // 5. 还原受保护的 token
    return str.replace(/\u0000YYT_TOK_(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || "");
  }

  function renderNestedListHtml(items) {
    if (!items.length) return "";
    let out = "";
    const stack = []; // { tag: 'ul'|'ol', indent: number }

    const closeTop = () => {
      const top = stack.pop();
      if (top) out += `</li></${top.tag}>`;
    };

    for (const item of items) {
      const top = stack[stack.length - 1];
      if (!top) {
        stack.push({ tag: item.tag, indent: item.indent });
        out += `<${item.tag}><li>${item.html}`;
      } else if (item.indent > top.indent) {
        stack.push({ tag: item.tag, indent: item.indent });
        out += `<${item.tag}><li>${item.html}`;
      } else {
        while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) {
          closeTop();
        }
        const cur = stack[stack.length - 1];
        if (cur && cur.tag !== item.tag && item.indent === cur.indent) {
          closeTop();
          stack.push({ tag: item.tag, indent: item.indent });
          out += `<${item.tag}><li>${item.html}`;
        } else {
          out += `</li><li>${item.html}`;
        }
      }
    }
    while (stack.length) closeTop();
    return out;
  }

  function parseTableAlign(sepLine) {
    if (!sepLine) return [];
    return sepLine
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => {
        const c = cell.trim();
        if (/^:-+:$/.test(c)) return "center";
        if (/^-+:$/.test(c)) return "right";
        if (/^:-+$/.test(c)) return "left";
        return "";
      });
  }

  function parseMarkdownFull(raw, fallbackTitle = "") {
    let content = (raw || "").replace(/\r\n/g, "\n");
    const meta = {};
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n?/);
    if (fmMatch) {
      fmMatch[1].split("\n").forEach((ln) => {
        const m = ln.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
        if (m) meta[m[1].toLowerCase()] = m[2].trim().replace(/^["']|["']$/g, "");
      });
      content = content.slice(fmMatch[0].length);
    }

    // 0. 兼容隐藏注释元数据 <!-- yyt-meta: date="..."; status="..." -->
    const yytMetaMatch = content.match(/<!--\s*yyt-meta:\s*([\s\S]*?)\s*-->\n?/i);
    if (yytMetaMatch) {
      const mDate = yytMetaMatch[1].match(/date="([^"]*)"/i);
      const mStatus = yytMetaMatch[1].match(/status="([^"]*)"/i);
      if (mDate && !meta.date) meta.date = mDate[1];
      if (mStatus && !meta.status) meta.status = mStatus[1];
      content = content.replace(yytMetaMatch[0], "");
    }

    const specialChunks = [];
    const stashSpecial = (renderedHtml) => {
      const token = `__YYT_SPECIAL_${specialChunks.length}__`;
      specialChunks.push(renderedHtml);
      return `\n${token}\n`;
    };

    // 1. 提取自包含小组件片段
    content = content.replace(
      /<!--\s*widget:id=([a-zA-Z0-9_-]+)(?:;ver=(\d+))?(?:;inst=([a-zA-Z0-9_-]+))?\s*-->\s*([\s\S]*?)\s*<!--\s*\/widget\s*-->/gi,
      (_, wid, ver, inst, innerHtml) => {
        const instId = inst || ("w" + Math.random().toString(36).slice(2, 8));
        return stashSpecial(buildWidgetInstanceHtml(wid, ver || "1", instId, innerHtml.trim()));
      }
    );

    // 2. 提取 callout 注释包裹块
    content = content.replace(
      /<!--\s*callout:([a-zA-Z0-9_-]+)(?:;icon=([^>\s]+))?\s*-->\s*([\s\S]*?)\s*<!--\s*\/callout\s*-->/gi,
      (_, color, icon, bodyRaw) => {
        const cleaned = bodyRaw.trim().replace(/^>\s?/gm, "");
        const safeIcon = escapeHtml(icon || "📌");
        return stashSpecial(
          `<div class="callout ${escapeHtml(color || "yellow")}"><span class="callout-icon">${safeIcon}</span><div class="callout-body">${mdInlineToHtml(cleaned).replace(/\n/g, "<br />")}</div></div>`
        );
      }
    );

    // 3. 提取原生 <details>...</details> 块，避免被 escapeHtml 破坏
    content = content.replace(/<details\b[^>]*>[\s\S]*?<\/details>/gi, (rawDetails) => {
      return stashSpecial(sanitizeHtml(rawDetails));
    });

    const lines = content.split("\n");
    const html = [];
    let inCode = false;
    let fenceChar = "";
    let fenceLen = 0;
    let codeLang = "";
    let codeBuf = [];
    let inMath = false;
    let mathBuf = [];
    let listItems = [];
    let tableBuf = [];
    let quoteBuf = [];

    const flushList = () => {
      if (!listItems.length) return;
      html.push(renderNestedListHtml(listItems));
      listItems = [];
    };

    const flushQuote = () => {
      if (!quoteBuf.length) return;
      const first = quoteBuf[0].trim();
      const alertMatch = first.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
      if (alertMatch) {
        const kind = alertMatch[1].toUpperCase();
        const iconMap = { NOTE: "ℹ️", TIP: "💡", IMPORTANT: "📌", WARNING: "⚠️", CAUTION: "🚨" };
        const clsMap = { NOTE: "blue", TIP: "green", IMPORTANT: "yellow", WARNING: "yellow", CAUTION: "red" };
        const bodyLines = [];
        if (alertMatch[2]) bodyLines.push(alertMatch[2]);
        bodyLines.push(...quoteBuf.slice(1));
        html.push(
          `<div class="callout ${clsMap[kind] || "yellow"}" data-alert="${kind}"><span class="callout-icon">${iconMap[kind] || "📌"}</span><div class="callout-body">${bodyLines.map(mdInlineToHtml).join("<br />")}</div></div>`
        );
      } else {
        html.push(`<blockquote>${quoteBuf.map(mdInlineToHtml).join("<br />")}</blockquote>`);
      }
      quoteBuf = [];
    };

    const flushTable = () => {
      if (!tableBuf.length) return;
      const sepIdx = tableBuf.findIndex((r) => /^\|[\s:|-]+\|$/.test(r.trim()));
      const aligns = sepIdx >= 0 ? parseTableAlign(tableBuf[sepIdx]) : [];
      const rows = tableBuf.filter((r) => !/^\|[\s:|-]+\|$/.test(r.trim()));
      if (rows.length) {
        const parseRow = (r) => r.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
        const alignStyle = (ci) => (aligns[ci] ? ` style="text-align:${aligns[ci]};"` : "");
        const head = parseRow(rows[0]).map((c, ci) => `<th${alignStyle(ci)}>${mdInlineToHtml(c)}</th>`).join("");
        const body = rows.slice(1).map((r) => `<tr>${parseRow(r).map((c, ci) => `<td${alignStyle(ci)}>${mdInlineToHtml(c)}</td>`).join("")}</tr>`).join("");
        html.push(`<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`);
      }
      tableBuf = [];
    };

    let skippedLeadingTitleH1 = false;
    for (const ln of lines) {
      // 代码围栏（支持 3+ 反引号和 ~~~ 波浪号）
      const fenceMatch = ln.match(/^(`{3,}|~{3,})(.*)$/);
      if (fenceMatch && !inMath) {
        if (!inCode) {
          flushList();
          flushTable();
          flushQuote();
          inCode = true;
          fenceChar = fenceMatch[1][0];
          fenceLen = fenceMatch[1].length;
          codeLang = fenceMatch[2].trim().toLowerCase();
          codeBuf = [];
          continue;
        }
        if (fenceMatch[1][0] === fenceChar && fenceMatch[1].length >= fenceLen && !fenceMatch[2].trim()) {
          inCode = false;
          const codeText = codeBuf.join("\n");
          if (codeLang === "mermaid") html.push(buildMermaidBlockHtml(codeText));
          else html.push(buildCodeBlockHtml(codeText, codeLang));
          continue;
        }
      }
      if (inCode) { codeBuf.push(ln); continue; }

      // 块级公式 $$...$$
      if (ln.trim() === "$$") {
        flushList();
        flushTable();
        flushQuote();
        if (!inMath) {
          inMath = true;
          mathBuf = [];
        } else {
          inMath = false;
          html.push(buildMathBlockHtml(mathBuf.join("\n")));
        }
        continue;
      }
      if (inMath) { mathBuf.push(ln); continue; }

      // 特殊占位符（widget / callout / details）
      const spMatch = ln.trim().match(/^__YYT_SPECIAL_(\d+)__$/);
      if (spMatch) {
        flushList();
        flushTable();
        flushQuote();
        html.push(specialChunks[Number(spMatch[1])] || "");
        continue;
      }

      // 表格
      if (/^\|.*\|$/.test(ln.trim())) {
        flushList();
        flushQuote();
        tableBuf.push(ln);
        continue;
      }
      flushTable();

      // 引用块 / GFM Alert
      if (ln.startsWith("> ") || ln === ">") {
        flushList();
        quoteBuf.push(ln.startsWith("> ") ? ln.slice(2) : "");
        continue;
      }
      flushQuote();

      // 待办 / 无序列表 / 有序列表（含缩进嵌套）
      const tdMatch = ln.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
      const ulMatch = ln.match(/^(\s*)[-*+]\s+(.*)$/);
      const olMatch = ln.match(/^(\s*)\d+\.\s+(.*)$/);
      if (tdMatch) {
        flushList();
        const checked = tdMatch[2].toLowerCase() === "x" ? " checked" : "";
        html.push(`<div class="todo-item${checked ? " done" : ""}"><input type="checkbox"${checked} /><span>${mdInlineToHtml(tdMatch[3])}</span></div>`);
      } else if (ulMatch) {
        listItems.push({ tag: "ul", indent: Math.floor(ulMatch[1].replace(/\t/g, "  ").length / 2), html: mdInlineToHtml(ulMatch[2]) });
      } else if (olMatch) {
        listItems.push({ tag: "ol", indent: Math.floor(olMatch[1].replace(/\t/g, "  ").length / 2), html: mdInlineToHtml(olMatch[2]) });
      } else {
        flushList();
        if (!ln.trim()) continue;
        if (/^([-*_])\1{2,}\s*$/.test(ln.trim())) {
          html.push("<hr />");
        } else if (/^(#{1,6})\s+(.*)$/.test(ln)) {
          const hm = ln.match(/^(#{1,6})\s+(.*)$/);
          const lvl = hm[1].length;
          const text = hm[2].trim();
          if (lvl === 1 && !meta.title) {
            meta.title = text;
            skippedLeadingTitleH1 = true;
          } else if (
            lvl === 1 &&
            !skippedLeadingTitleH1 &&
            html.length === 0 &&
            meta.title &&
            text.replace(/\s+/g, " ") === meta.title.trim().replace(/\s+/g, " ")
          ) {
            // 当 front matter 已有 title 且正文首个块是与之同名的 H1 时，跳过以避免标题重复显示
            skippedLeadingTitleH1 = true;
          } else {
            html.push(`<h${lvl}>${mdInlineToHtml(text)}</h${lvl}>`);
          }
        } else {
          html.push(`<p>${mdInlineToHtml(ln)}</p>`);
        }
      }
    }

    if (inCode) {
      const codeText = codeBuf.join("\n");
      if (codeLang === "mermaid") html.push(buildMermaidBlockHtml(codeText));
      else html.push(buildCodeBlockHtml(codeText, codeLang));
    }
    if (inMath && mathBuf.length) {
      html.push(buildMathBlockHtml(mathBuf.join("\n")));
    }
    flushList();
    flushTable();
    flushQuote();
    if (!meta.title && fallbackTitle) meta.title = fallbackTitle;
    return { meta, html: html.join("\n") };
  }

  function serializeListElement(listEl, depth, resolveImage) {
    const out = [];
    const tag = listEl.tagName.toLowerCase();
    const pad = "  ".repeat(depth);
    Array.from(listEl.children).forEach((li, i) => {
      if (li.tagName.toLowerCase() !== "li") return;
      const inlineParts = [];
      const nestedLists = [];
      Array.from(li.childNodes).forEach((child) => {
        if (child.nodeType === Node.ELEMENT_NODE && (child.tagName.toLowerCase() === "ul" || child.tagName.toLowerCase() === "ol")) {
          nestedLists.push(child);
        } else {
          inlineParts.push(inlineHtmlToMd(child, resolveImage));
        }
      });
      const prefix = tag === "ol" ? `${i + 1}. ` : "- ";
      out.push(`${pad}${prefix}${inlineParts.join("").trim()}`);
      nestedLists.forEach((nl) => {
        out.push(...serializeListElement(nl, depth + 1, resolveImage));
      });
    });
    return out;
  }

  function convertEditorToMarkdown(opts) {
    const { titleEl, dateEl, statusEl, editorEl, imageResolver } = opts;
    const titleText = (titleEl?.textContent?.trim() || "无标题笔记");
    const dateText = (dateEl?.textContent?.trim() || "");
    const statusText = (statusEl?.textContent?.trim() || "");
    const safeDate = dateText.replace(/"/g, '\\"');
    const safeStatus = statusText.replace(/"/g, '\\"');
    const lines = [`# ${titleText}`];
    if (safeDate || safeStatus) {
      lines.push(`<!-- yyt-meta: date="${safeDate}"; status="${safeStatus}" -->`);
    }
    lines.push("");
    let imgIdx = 0;
    const resolveInlineImage = (src) => {
      imgIdx += 1;
      return typeof imageResolver === "function" ? imageResolver(src, imgIdx) : src;
    };

    const children = Array.from(editorEl.children);
    for (let idx = 0; idx < children.length; idx++) {
      const el = children[idx];
      const tag = el.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        const lvl = Number(tag[1]);
        lines.push(`${"#".repeat(lvl)} ${inlineHtmlToMd(el, resolveInlineImage).trim()}`, "");
      } else if (tag === "p") {
        const txt = inlineHtmlToMd(el, resolveInlineImage).trim();
        if (txt) lines.push(txt, "");
      } else if (tag === "blockquote") {
        lines.push(`> ${inlineHtmlToMd(el, resolveInlineImage).trim().replace(/\n/g, "\n> ")}`, "");
      } else if (tag === "hr") {
        lines.push("---", "");
      } else if (tag === "pre") {
        const codeEl = el.querySelector("code");
        const lang = el.dataset.lang || (codeEl?.className.match(/language-([a-z0-9_+#.-]+)/i)?.[1] || "");
        const body = (codeEl ? codeEl.textContent : el.textContent).replace(/\n$/, "");
        const fence = body.includes("```") ? "````" : "```";
        lines.push(`${fence}${lang}`, body, fence, "");
      } else if (tag === "ul" || tag === "ol") {
        lines.push(...serializeListElement(el, 0, resolveInlineImage), "");
      } else if (tag === "details") {
        lines.push(el.outerHTML.trim(), "");
      } else if (el.classList.contains("todo-item")) {
        const cb = el.querySelector('input[type="checkbox"]');
        const span = el.querySelector("span");
        const txt = (span ? inlineHtmlToMd(span, resolveInlineImage) : (el.textContent || "")).trim();
        lines.push(`- [${cb && cb.checked ? "x" : " "}] ${txt}`);
        const nextEl = children[idx + 1];
        if (!nextEl || !nextEl.classList.contains("todo-item")) lines.push("");
      } else if (el.classList.contains("math-block")) {
        const tex = (el.dataset.tex || el.textContent || "").trim();
        lines.push("$$", tex, "$$", "");
      } else if (el.classList.contains("callout")) {
        const alertKind = el.dataset.alert || "";
        const icon = el.querySelector(".callout-icon")?.textContent || "📌";
        const bodyEl = el.querySelector(".callout-body");
        const body = (bodyEl ? inlineHtmlToMd(bodyEl, resolveInlineImage) : (el.textContent || "")).trim();
        if (alertKind) {
          lines.push(`> [!${alertKind}]`, `> ${body.replace(/\n/g, "\n> ")}`, "");
        } else {
          const colorCls = Array.from(el.classList).find((c) => c !== "callout") || "yellow";
          lines.push(`<!-- callout:${colorCls};icon=${icon} -->`, `> ${body.replace(/\n/g, "\n> ")}`, "<!-- /callout -->", "");
        }
      } else if (el.classList.contains("widget-instance")) {
        const wid = el.dataset.widgetId || "widget";
        const ver = el.dataset.widgetVer || "1";
        const inst = el.dataset.widgetInst || ("w" + Math.random().toString(36).slice(2, 8));
        const src = el.querySelector(".widget-source");
        const preview = el.querySelector(".widget-preview");
        const rawHtml = (el.classList.contains("editing") && src ? src.value : (preview ? preview.innerHTML : (src ? src.value : "")))
          .replace(/\s+data-wgt-selected=["'][^"']*["']/gi, "")
          .trim();
        lines.push(
          `<!-- widget:id=${wid};ver=${ver};inst=${inst} -->`,
          rawHtml,
          "<!-- /widget -->",
          ""
        );
      } else if (el.classList.contains("mermaid-block")) {
        const code = (el.querySelector(".mermaid-source")?.value || "").trim();
        lines.push("```mermaid", code, "```", "");
      } else if (tag === "table") {
        const rows = Array.from(el.querySelectorAll("tr"));
        rows.forEach((tr, ri) => {
          const cellEls = Array.from(tr.querySelectorAll("th, td"));
          const cells = cellEls.map((c) => inlineHtmlToMd(c, resolveInlineImage).trim().replace(/\|/g, "\\|"));
          lines.push(`| ${cells.join(" | ")} |`);
          if (ri === 0) {
            const seps = cellEls.map((c) => {
              const al = (c.style?.textAlign || c.getAttribute?.("align") || "").toLowerCase();
              if (al === "center") return ":---:";
              if (al === "right") return "---:";
              if (al === "left") return ":---";
              return "---";
            });
            lines.push(`| ${seps.join(" | ")} |`);
          }
        });
        lines.push("");
      } else if (tag === "figure" && el.classList.contains("img-block")) {
        const im = el.querySelector("img");
        const cap = (el.querySelector("figcaption")?.textContent || "图片").trim() || "图片";
        if (im) {
          imgIdx += 1;
          const src = imageResolver(im.src, imgIdx);
          lines.push(`![${cap}](${src})`, "");
        }
      }
    }
    return lines.join("\n");
  }

  window.YYTMarkdown = {
    buildWidgetInstanceHtml,
    buildCodeBlockHtml,
    buildMermaidBlockHtml,
    buildMathBlockHtml,
    inlineHtmlToMd,
    mdInlineToHtml,
    parseMarkdownFull,
    convertEditorToMarkdown
  };
})();
