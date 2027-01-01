/**
 * 实时 Markdown 输入触发、块级键盘语义与选区自动包裹（P0-3 / P0-4 / P1-10）
 * 严格避开中文输入法 IME 组合态（isComposing）。
 * 依赖：window.YYTUtils, window.YYTMarkdown
 */
(function () {
  "use strict";

  const { escapeHtml } = window.YYTUtils;

  function isEditableBodyTarget(target, editor) {
    if (!target || !editor.contains(target)) return false;
    if (target.closest && target.closest(".widget-source, .mermaid-source, .widget-preview, textarea, input, select")) {
      return false;
    }
    return true;
  }

  function getCurrentBlock(editor) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    let node = sel.anchorNode;
    if (!node || !editor.contains(node)) return null;
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
    if (!node || node === editor) return null;
    const block = node.closest("h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, .todo-item");
    return block && editor.contains(block) ? block : null;
  }

  function getCaretTextBeforeInBlock(block) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!block.contains(range.startContainer)) return null;
    try {
      const pre = range.cloneRange();
      pre.selectNodeContents(block);
      pre.setEnd(range.startContainer, range.startOffset);
      return pre.toString();
    } catch (_) {
      return null;
    }
  }

  function placeCaretAtStart(el) {
    const sel = window.getSelection();
    const range = document.createRange();
    range.setStart(el, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function placeCaretAtEnd(el) {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function isCaretAtStartOfBlock(block) {
    const before = getCaretTextBeforeInBlock(block);
    return before !== null && before.length === 0;
  }

  function isCaretAtEndOfBlock(block) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    try {
      const post = range.cloneRange();
      post.selectNodeContents(block);
      post.setStart(range.endContainer, range.endOffset);
      return post.toString().length === 0;
    } catch (_) {
      return false;
    }
  }

  function replaceBlockWithParagraph(block, initialHtml = "<br>") {
    const p = document.createElement("p");
    p.innerHTML = initialHtml;
    block.replaceWith(p);
    placeCaretAtStart(p);
    return p;
  }

  function tryInlineMarkdownTransform(editor, scheduleSave) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) return false;
    if (node.parentElement && node.parentElement.closest("code, pre")) return false;
    const offset = sel.anchorOffset;
    const text = node.textContent;
    const before = text.slice(0, offset);
    const after = text.slice(offset);

    const rules = [
      { re: /`([^`\n]+)`$/, tag: "code" },
      { re: /\*\*([^*\n]+)\*\*$/, tag: "strong" },
      { re: /~~([^~\n]+)~~$/, tag: "s" },
      { re: /==([^=\n]+)==$/, tag: "mark" },
      { re: /(?:^|[^*])\*([^*\n]+)\*$/, tag: "em", preservePrefix: true }
    ];

    for (const r of rules) {
      const m = before.match(r.re);
      if (!m) continue;
      let matchStart = before.length - m[0].length;
      const content = m[1];
      if (!content) continue;
      if (r.preservePrefix && m[0].length > content.length + 2) {
        matchStart += 1;
      }
      const prefix = before.slice(0, matchStart);
      const frag = document.createDocumentFragment();
      if (prefix) frag.appendChild(document.createTextNode(prefix));
      const newEl = document.createElement(r.tag);
      newEl.textContent = content;
      frag.appendChild(newEl);
      const zwspOrAfter = document.createTextNode(after || "\u200B");
      frag.appendChild(zwspOrAfter);

      const parent = node.parentNode;
      parent.replaceChild(frag, node);

      const newRange = document.createRange();
      newRange.setStart(zwspOrAfter, after ? 0 : 1);
      newRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(newRange);
      scheduleSave();
      return true;
    }
    return false;
  }

  function tryBlockMarkdownTrigger(editor, block, opts) {
    const { scheduleSave, rebuildTOC, insertMermaidBlock } = opts;
    if (!block || (block.tagName !== "P" && block.tagName !== "DIV")) return false;
    if (block.classList.contains("todo-item") || block.classList.contains("callout") || block.classList.contains("callout-body")) return false;
    if (block.closest && block.closest(".callout, .todo-item, .widget-instance, .mermaid-block")) return false;
    const raw = (block.textContent || "").replace(/\u200B/g, "");
    const before = getCaretTextBeforeInBlock(block);
    if (before === null) return false;
    const cleanBefore = before.replace(/\u200B/g, "").replace(/\u00A0/g, " ");

    // 标题 # ~ ###### + 空格
    const hMatch = cleanBefore.match(/^(#{1,6})\s$/);
    if (hMatch) {
      const lvl = hMatch[1].length;
      const rest = raw.slice(hMatch[0].length);
      const h = document.createElement(`h${lvl}`);
      h.innerHTML = rest ? escapeHtml(rest) : "<br>";
      block.replaceWith(h);
      placeCaretAtStart(h);
      scheduleSave();
      if (rebuildTOC) rebuildTOC();
      return true;
    }

    // 引用 > + 空格
    if (cleanBefore === "> ") {
      const rest = raw.slice(2);
      const bq = document.createElement("blockquote");
      bq.innerHTML = rest ? escapeHtml(rest) : "<br>";
      block.replaceWith(bq);
      placeCaretAtStart(bq);
      scheduleSave();
      return true;
    }

    // 待办 - [ ] / - [x] + 空格
    const tdMatch = cleanBefore.match(/^[-*+]\s\[([ xX])\]\s$/);
    if (tdMatch) {
      const checked = tdMatch[1].toLowerCase() === "x";
      const rest = raw.slice(tdMatch[0].length);
      const div = document.createElement("div");
      div.className = `todo-item${checked ? " done" : ""}`;
      div.innerHTML = `<input type="checkbox"${checked ? " checked" : ""} /><span>${rest ? escapeHtml(rest) : "<br>"}</span>`;
      block.replaceWith(div);
      placeCaretAtStart(div.querySelector("span"));
      scheduleSave();
      return true;
    }

    // 无序列表 - / * / + + 空格
    if (/^[-*+]\s$/.test(cleanBefore)) {
      const rest = raw.slice(2);
      const ul = document.createElement("ul");
      const li = document.createElement("li");
      li.innerHTML = rest ? escapeHtml(rest) : "<br>";
      ul.appendChild(li);
      block.replaceWith(ul);
      placeCaretAtStart(li);
      scheduleSave();
      return true;
    }

    // 有序列表 1. + 空格
    if (/^1\.\s$/.test(cleanBefore)) {
      const rest = raw.slice(3);
      const ol = document.createElement("ol");
      const li = document.createElement("li");
      li.innerHTML = rest ? escapeHtml(rest) : "<br>";
      ol.appendChild(li);
      block.replaceWith(ol);
      placeCaretAtStart(li);
      scheduleSave();
      return true;
    }

    // 分割线 --- / *** / ___
    if (/^([-*_])\1{2,}$/.test(raw.trim())) {
      const hr = document.createElement("hr");
      const p = document.createElement("p");
      p.innerHTML = "<br>";
      block.replaceWith(hr);
      hr.after(p);
      placeCaretAtStart(p);
      scheduleSave();
      return true;
    }

    // 代码块 ```lang + 回车（由 keydown Enter 调用时传入）
    const fenceMatch = raw.trim().match(/^(`{3,}|~{3,})([a-zA-Z0-9_+#.-]*)$/);
    if (fenceMatch && opts.fromEnter) {
      const lang = (fenceMatch[2] || "").toLowerCase();
      if (lang === "mermaid" && typeof insertMermaidBlock === "function") {
        const p = document.createElement("p");
        p.innerHTML = "<br>";
        block.replaceWith(p);
        placeCaretAtStart(p);
        insertMermaidBlock("flowchart LR\n  A[输入] --> B[处理] --> C[输出]", true);
        return true;
      }
      const pre = document.createElement("pre");
      if (lang) pre.dataset.lang = lang;
      const code = document.createElement("code");
      if (lang) code.className = `language-${lang}`;
      code.textContent = "\n";
      pre.appendChild(code);
      const afterP = document.createElement("p");
      afterP.innerHTML = "<br>";
      block.replaceWith(pre);
      pre.after(afterP);
      placeCaretAtStart(code);
      scheduleSave();
      return true;
    }

    // 块级公式 $$ + 回车
    if (raw.trim() === "$$" && opts.fromEnter) {
      const box = document.createElement("div");
      box.className = "math-block";
      box.dataset.tex = "E = mc^2";
      box.contentEditable = "false";
      box.innerHTML = '<span class="math-label">LaTeX</span><code class="math-tex">E = mc^2</code>';
      const afterP = document.createElement("p");
      afterP.innerHTML = "<br>";
      block.replaceWith(box);
      box.after(afterP);
      placeCaretAtStart(afterP);
      scheduleSave();
      return true;
    }

    return false;
  }

  function handleSelectionWrap(e, editor, scheduleSave) {
    const pairs = {
      "*": ["*", "*"],
      "_": ["_", "_"],
      "`": ["`", "`"],
      "~": ["~~", "~~"],
      "[": ["[", "]"],
      "(": ["(", ")"],
      '"': ['"', '"'],
      "'": ["'", "'"]
    };
    const pair = pairs[e.key];
    if (!pair) return false;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return false;
    const selected = sel.toString();
    if (!selected) return false;

    e.preventDefault();
    if (e.key === "`") {
      document.execCommand("insertHTML", false, `<code>${escapeHtml(selected)}</code>`);
    } else if (e.key === "*" && selected.length) {
      document.execCommand("italic", false, null);
    } else {
      document.execCommand("insertText", false, `${pair[0]}${selected}${pair[1]}`);
    }
    scheduleSave();
    return true;
  }

  function initLiveInput(editor, opts) {
    const { scheduleSave, rebuildTOC, insertMermaidBlock } = opts;
    let composing = false;

    editor.addEventListener("compositionstart", () => { composing = true; });
    editor.addEventListener("compositionend", () => { composing = false; });

    editor.addEventListener("input", (e) => {
      if (composing || e.isComposing) return;
      if (!isEditableBodyTarget(e.target, editor)) return;
      const block = getCurrentBlock(editor);
      if (block && tryBlockMarkdownTrigger(editor, block, { scheduleSave, rebuildTOC, insertMermaidBlock, fromEnter: false })) {
        return;
      }
      if (e.data === "`" || e.data === "*" || e.data === "~" || e.data === "=") {
        tryInlineMarkdownTransform(editor, scheduleSave);
      }
    });

    editor.addEventListener("keydown", (e) => {
      if (composing || e.isComposing || e.keyCode === 229) return;
      if (!isEditableBodyTarget(e.target, editor)) return;

      // P1-10：选中文本自动包裹符号
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (handleSelectionWrap(e, editor, scheduleSave)) return;
      }

      const block = getCurrentBlock(editor);
      if (!block) return;
      const tag = block.tagName.toLowerCase();

      // P0-4：代码块内 Tab / Shift+Tab 缩进与 Ctrl+Enter 跳出，空代码块 Backspace 退出
      if (tag === "pre") {
        if (e.key === "Tab") {
          e.preventDefault();
          document.execCommand("insertText", false, "  ");
          scheduleSave();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          const p = document.createElement("p");
          p.innerHTML = "<br>";
          block.after(p);
          placeCaretAtStart(p);
          scheduleSave();
          return;
        }
        if (e.key === "Backspace" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
          const codeTxt = (block.textContent || "").replace(/[\u200B\r\n]/g, "");
          if (!codeTxt) {
            e.preventDefault();
            replaceBlockWithParagraph(block);
            scheduleSave();
            return;
          }
        }
        return;
      }

      // P0-4：列表 / 待办 Tab 缩进与反缩进
      if (tag === "li" && e.key === "Tab") {
        e.preventDefault();
        document.execCommand(e.shiftKey ? "outdent" : "indent", false, null);
        scheduleSave();
        return;
      }

      // Enter 键智能处理
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        // 检查 ```lang / $$ 回车触发
        if (tryBlockMarkdownTrigger(editor, block, { scheduleSave, rebuildTOC, insertMermaidBlock, fromEnter: true })) {
          e.preventDefault();
          return;
        }
        // 标题行尾回车 -> 干净的 <p>
        if (/^h[1-6]$/.test(tag) && isCaretAtEndOfBlock(block)) {
          e.preventDefault();
          const p = document.createElement("p");
          p.innerHTML = "<br>";
          block.after(p);
          placeCaretAtStart(p);
          scheduleSave();
          return;
        }
        // 待办项回车 -> 空项退出为 <p>，非空项新建下一条待办
        if (block.classList.contains("todo-item")) {
          e.preventDefault();
          const txt = (block.querySelector("span")?.textContent || "").replace(/\u200B/g, "").trim();
          if (!txt) {
            replaceBlockWithParagraph(block);
          } else {
            const next = document.createElement("div");
            next.className = "todo-item";
            next.innerHTML = '<input type="checkbox" /><span><br></span>';
            block.after(next);
            placeCaretAtStart(next.querySelector("span"));
          }
          scheduleSave();
          return;
        }
        // 空列表项 / 空引用回车 -> 退出块降级为 <p>
        if ((tag === "li" || tag === "blockquote") && !(block.textContent || "").replace(/\u200B/g, "").trim()) {
          e.preventDefault();
          if (tag === "li") {
            const list = block.parentElement;
            const p = document.createElement("p");
            p.innerHTML = "<br>";
            if (list && list.children.length === 1) {
              list.replaceWith(p);
            } else {
              list.after(p);
              block.remove();
            }
            placeCaretAtStart(p);
          } else {
            replaceBlockWithParagraph(block);
          }
          scheduleSave();
          return;
        }
        // 空提示框回车 -> 退出并删除提示框，降级为 <p>
        const emptyCallout = block.closest && block.closest(".callout");
        if (emptyCallout) {
          const bodyEl = emptyCallout.querySelector(".callout-body") || emptyCallout;
          const bodyTxt = (bodyEl.textContent || "").replace(/\u200B/g, "").trim();
          if (!bodyTxt) {
            e.preventDefault();
            replaceBlockWithParagraph(emptyCallout);
            scheduleSave();
            return;
          }
        }
      }

      // Backspace 键智能降级
      if (e.key === "Backspace" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const callout = block.closest && block.closest(".callout");
        if (callout) {
          const bodyEl = callout.querySelector(".callout-body") || callout;
          const bodyTxt = (bodyEl.textContent || "").replace(/\u200B/g, "").trim();
          if (!bodyTxt || isCaretAtStartOfBlock(bodyEl)) {
            const rawHtml = bodyTxt ? (bodyEl.innerHTML || "<br>") : "<br>";
            e.preventDefault();
            replaceBlockWithParagraph(callout, rawHtml);
            scheduleSave();
            return;
          }
        }
        if (isCaretAtStartOfBlock(block)) {
          if (/^h[1-6]$/.test(tag) || tag === "blockquote") {
            e.preventDefault();
            const html = block.innerHTML || "<br>";
            replaceBlockWithParagraph(block, html);
            scheduleSave();
            if (rebuildTOC) rebuildTOC();
            return;
          }
          if (tag === "li" && !(block.textContent || "").replace(/\u200B/g, "").trim()) {
            const list = block.parentElement;
            e.preventDefault();
            const p = document.createElement("p");
            p.innerHTML = "<br>";
            if (list && list.children.length <= 1) {
              list.replaceWith(p);
              placeCaretAtStart(p);
            } else {
              const prev = block.previousElementSibling;
              block.remove();
              if (prev) {
                placeCaretAtEnd(prev);
              } else {
                list.before(p);
                placeCaretAtStart(p);
              }
            }
            scheduleSave();
            return;
          }
          if (block.classList.contains("todo-item")) {
            const txt = (block.querySelector("span")?.textContent || "").replace(/\u200B/g, "");
            if (!txt.trim()) {
              e.preventDefault();
              replaceBlockWithParagraph(block);
              scheduleSave();
              return;
            }
          }
        }
      }
    });
  }

  window.YYTLiveInput = { initLiveInput, getCurrentBlock, placeCaretAtStart, placeCaretAtEnd };
})();
