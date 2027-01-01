/**
 * 编辑器增强交互模块：斜杠命令 `/`、查找替换 `Ctrl+F/H`、表格悬浮工具条、代码块语言/复制（P1-7 / P1-8 / P1-9 / P2-12）
 * 依赖：window.YYTUtils, window.YYTDialogs
 */
(function () {
  "use strict";

  const { escapeHtml } = window.YYTUtils;
  const { showToast } = window.YYTDialogs;

  // ================= P1-7: 行首 `/` 斜杠命令菜单 =================
  function initSlashMenu(editor, opts) {
    const { runInsertCmd, insertWidgetInstance } = opts;
    const menu = document.createElement("div");
    menu.className = "slash-menu";
    menu.id = "slashMenu";
    menu.hidden = true;
    document.body.appendChild(menu);

    let items = [];
    let activeIdx = 0;
    let activeBlock = null;
    let composing = false;

    const baseItems = [
      { title: "一级标题", meta: "H1", run: () => runInsertCmd("h1") },
      { title: "二级标题", meta: "H2", run: () => runInsertCmd("h2") },
      { title: "三级标题", meta: "H3", run: () => runInsertCmd("h3") },
      { title: "无序列表", meta: "- ", run: () => runInsertCmd("ul") },
      { title: "有序列表", meta: "1. ", run: () => runInsertCmd("ol") },
      { title: "待办事项", meta: "[ ]", run: () => runInsertCmd("todo") },
      { title: "引用块", meta: "> ", run: () => runInsertCmd("quote") },
      { title: "提示卡片", meta: "Callout", run: () => runInsertCmd("callout") },
      { title: "折叠块", meta: "Details", run: () => runInsertCmd("details") },
      { title: "代码块", meta: "```", run: () => runInsertCmd("code") },
      { title: "块级公式", meta: "$$", run: () => runInsertCmd("math") },
      { title: "表格", meta: "Table", run: () => runInsertCmd("table") },
      { title: "流程图", meta: "Mermaid", run: () => runInsertCmd("flowchart") },
      { title: "分割线", meta: "---", run: () => runInsertCmd("hr") }
    ];

    let cachedWidgets = [];
    async function loadWidgetsForSlash() {
      if (!window.NoteHost || window.NoteHost.getBackend() === "browser") return;
      try {
        const res = await window.NoteHost.list_widgets();
        if (res.ok && res.data?.active) {
          cachedWidgets = res.data.active;
        }
      } catch (_) {}
    }

    function close() {
      menu.hidden = true;
      activeBlock = null;
    }

    function render(query) {
      const q = (query || "").trim().toLowerCase();
      const widgetItems = cachedWidgets.map((w) => ({
        title: `组件：${w.name}`,
        meta: w.category || "Widget",
        run: () => insertWidgetInstance(w)
      }));
      items = [...baseItems, ...widgetItems].filter(
        (it) => !q || it.title.toLowerCase().includes(q) || it.meta.toLowerCase().includes(q)
      );
      activeIdx = 0;
      menu.innerHTML = "";
      if (!items.length) {
        menu.innerHTML = '<div class="slash-empty">无匹配项</div>';
        return;
      }
      items.forEach((it, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `slash-item${idx === 0 ? " active" : ""}`;
        btn.innerHTML = `<span>${escapeHtml(it.title)}</span><span class="slash-meta">${escapeHtml(it.meta)}</span>`;
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          applyItem(idx);
        });
        menu.appendChild(btn);
      });
    }

    function applyItem(idx) {
      const it = items[idx];
      if (!it) return;
      const blk = activeBlock;
      close();
      if (blk) {
        blk.innerHTML = "<br>";
        const sel = window.getSelection();
        const range = document.createRange();
        range.setStart(blk, 0);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      it.run();
    }

    function positionNearCaret() {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      const left = Math.min(Math.max(rect.left, 16), window.innerWidth - 260);
      const top = Math.min(rect.bottom + 6, window.innerHeight - 280);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    }

    editor.addEventListener("compositionstart", () => { composing = true; });
    editor.addEventListener("compositionend", () => { composing = false; });

    editor.addEventListener("input", () => {
      if (composing) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !sel.isCollapsed) { close(); return; }
      const node = sel.anchorNode;
      if (!node || !editor.contains(node)) { close(); return; }
      const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      if (!el || el.closest("pre, code, .widget-source, .mermaid-source, .widget-preview")) { close(); return; }
      const blk = el.closest("p, div");
      if (!blk || blk === editor || blk.classList.contains("todo-item")) { close(); return; }
      const txt = (blk.textContent || "").replace(/\u200B/g, "");
      const m = txt.match(/^\/([^\s]*)$/);
      if (!m) { close(); return; }
      const firstOpen = menu.hidden;
      activeBlock = blk;
      if (firstOpen) loadWidgetsForSlash().then(() => { if (!menu.hidden) render(m[1]); });
      render(m[1]);
      positionNearCaret();
      menu.hidden = false;
    });

    editor.addEventListener("keydown", (e) => {
      if (menu.hidden) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % Math.max(1, items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + Math.max(1, items.length)) % Math.max(1, items.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        applyItem(activeIdx);
        return;
      } else if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      } else {
        return;
      }
      menu.querySelectorAll(".slash-item").forEach((el, i) => el.classList.toggle("active", i === activeIdx));
      menu.children[activeIdx]?.scrollIntoView({ block: "nearest" });
    });

    document.addEventListener("click", (e) => {
      if (!menu.hidden && !menu.contains(e.target)) close();
    });
  }

  // ================= P1-8: 查找与替换条（CSS Custom Highlight API，零 DOM 污染） =================
  function initFindReplace(editor, scheduleSave, pushUndoSnapshot) {
    const bar = document.getElementById("findBar");
    if (!bar) return { open: () => {} };

    const inputFind = document.getElementById("findInput");
    const inputReplace = document.getElementById("replaceInput");
    const replaceRow = document.getElementById("replaceRow");
    const countEl = document.getElementById("findCount");
    const chkCase = document.getElementById("findCase");

    let matches = [];
    let currentIdx = -1;

    const hasHighlightApi = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight === "function";

    function clearHighlights() {
      if (hasHighlightApi) {
        CSS.highlights.delete("yyt-find");
        CSS.highlights.delete("yyt-find-active");
      }
    }

    const MAX_MATCHES = 500;
    function collectMatches(query) {
      matches = [];
      if (!query) return;
      const caseSens = Boolean(chkCase?.checked);
      const q = caseSens ? query : query.toLowerCase();
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => {
          const p = n.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (p.closest(".widget-toolbar, .mermaid-toolbar, .code-copy-bar, .math-label, .callout-icon, script, style")) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      let node;
      while ((node = walker.nextNode())) {
        const text = node.nodeValue || "";
        const hay = caseSens ? text : text.toLowerCase();
        let pos = 0;
        while ((pos = hay.indexOf(q, pos)) !== -1) {
          const r = document.createRange();
          r.setStart(node, pos);
          r.setEnd(node, pos + q.length);
          matches.push(r);
          if (matches.length >= MAX_MATCHES) return;
          pos += Math.max(1, q.length);
        }
      }
    }

    function applyHighlights() {
      clearHighlights();
      if (!matches.length) {
        if (countEl) countEl.textContent = inputFind.value ? "0/0" : "";
        return;
      }
      if (currentIdx < 0 || currentIdx >= matches.length) currentIdx = 0;
      if (countEl) countEl.textContent = `${currentIdx + 1}/${matches.length}`;

      if (hasHighlightApi) {
        const all = new Highlight(...matches);
        CSS.highlights.set("yyt-find", all);
        CSS.highlights.set("yyt-find-active", new Highlight(matches[currentIdx]));
      }
      const activeRange = matches[currentIdx];
      const rect = activeRange.getBoundingClientRect();
      if (rect.top < 70 || rect.bottom > window.innerHeight - 40) {
        activeRange.startContainer.parentElement?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }

    function runSearch(resetIdx = true) {
      collectMatches(inputFind.value);
      if (resetIdx) currentIdx = matches.length ? 0 : -1;
      applyHighlights();
    }

    function step(delta) {
      if (!matches.length) { runSearch(true); return; }
      currentIdx = (currentIdx + delta + matches.length) % matches.length;
      applyHighlights();
    }

    function replaceOne() {
      if (!matches.length) return;
      if (typeof pushUndoSnapshot === "function") pushUndoSnapshot();
      const r = matches[currentIdx];
      const rep = inputReplace.value;
      r.deleteContents();
      r.insertNode(document.createTextNode(rep));
      editor.normalize();
      scheduleSave();
      runSearch(false);
    }

    function replaceAll() {
      if (!matches.length) return;
      if (typeof pushUndoSnapshot === "function") pushUndoSnapshot();
      const rep = inputReplace.value;
      const n = matches.length;
      for (let i = matches.length - 1; i >= 0; i--) {
        const r = matches[i];
        r.deleteContents();
        r.insertNode(document.createTextNode(rep));
      }
      editor.normalize();
      scheduleSave();
      runSearch(true);
      showToast(`已替换 ${n} 处`);
    }

    function open(showReplace = false) {
      bar.hidden = false;
      if (replaceRow) replaceRow.hidden = !showReplace;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && editor.contains(sel.anchorNode)) {
        inputFind.value = sel.toString().slice(0, 80);
      }
      inputFind.focus();
      inputFind.select();
      runSearch(true);
    }

    function close() {
      bar.hidden = true;
      clearHighlights();
    }

    let findTimer = null;
    inputFind?.addEventListener("input", () => {
      clearTimeout(findTimer);
      findTimer = setTimeout(() => runSearch(true), 120);
    });
    chkCase?.addEventListener("change", () => runSearch(true));
    inputFind?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    inputReplace?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); replaceOne(); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    document.getElementById("btnFindPrev")?.addEventListener("click", () => step(-1));
    document.getElementById("btnFindNext")?.addEventListener("click", () => step(1));
    document.getElementById("btnFindClose")?.addEventListener("click", close);
    document.getElementById("btnToggleReplace")?.addEventListener("click", () => {
      if (replaceRow) replaceRow.hidden = !replaceRow.hidden;
    });
    document.getElementById("btnReplaceOne")?.addEventListener("click", replaceOne);
    document.getElementById("btnReplaceAll")?.addEventListener("click", replaceAll);

    return { open, close };
  }

  // ================= P1-9: 普通表格悬浮工具条 + Tab 跳格 =================
  function initTableEnhancements(editor, scheduleSave) {
    const bar = document.createElement("div");
    bar.className = "table-toolbar";
    bar.hidden = true;
    bar.innerHTML =
      '<button type="button" data-tbl="add-row" title="在当前行下方插入一行">＋行</button>' +
      '<button type="button" data-tbl="del-row" title="删除当前行">－行</button>' +
      '<button type="button" data-tbl="add-col" title="在当前列右侧插入一列">＋列</button>' +
      '<button type="button" data-tbl="del-col" title="删除当前列">－列</button>' +
      '<span class="sel-sep"></span>' +
      '<button type="button" data-tbl="align-left" title="当前列左对齐">左</button>' +
      '<button type="button" data-tbl="align-center" title="当前列居中">中</button>' +
      '<button type="button" data-tbl="align-right" title="当前列右对齐">右</button>' +
      '<span class="sel-sep"></span>' +
      '<button type="button" data-tbl="del-table" class="danger-text" title="删除整个表格">删表</button>';
    document.body.appendChild(bar);

    let activeTable = null;
    let activeCell = null;

    function hide() {
      bar.hidden = true;
      activeTable = null;
      activeCell = null;
    }

    function position(table) {
      const rect = table.getBoundingClientRect();
      bar.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - 320))}px`;
      bar.style.top = `${Math.max(54, rect.top - 36)}px`;
    }

    editor.addEventListener("click", (e) => {
      const cell = e.target.closest("td, th");
      if (!cell || !editor.contains(cell) || cell.closest(".widget-instance")) {
        hide();
        return;
      }
      activeCell = cell;
      activeTable = cell.closest("table");
      if (activeTable) {
        position(activeTable);
        bar.hidden = false;
      }
    });

    window.addEventListener("scroll", () => {
      if (!bar.hidden && activeTable) position(activeTable);
    }, true);

    bar.addEventListener("mousedown", (e) => {
      if (e.target.closest("button[data-tbl]")) e.preventDefault();
    });

    bar.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-tbl]");
      if (!btn || !activeTable || !activeCell) return;
      const act = btn.dataset.tbl;
      const row = activeCell.parentElement;
      const colIdx = Array.from(row.children).indexOf(activeCell);
      const tbody = activeTable.querySelector("tbody") || activeTable;

      if (act === "add-row") {
        const colCount = row.children.length;
        const newTr = document.createElement("tr");
        for (let i = 0; i < colCount; i++) {
          const td = document.createElement("td");
          td.innerHTML = "<br>";
          newTr.appendChild(td);
        }
        if (row.parentElement.tagName === "THEAD") tbody.prepend(newTr);
        else row.after(newTr);
        scheduleSave();
      } else if (act === "del-row") {
        const bodyRows = tbody.querySelectorAll("tr");
        if (row.parentElement.tagName === "THEAD" || bodyRows.length <= 1) {
          showToast("至少保留表头和 1 行数据");
          return;
        }
        row.remove();
        hide();
        scheduleSave();
      } else if (act === "add-col") {
        activeTable.querySelectorAll("tr").forEach((tr) => {
          const isHead = tr.parentElement.tagName === "THEAD";
          const cell = document.createElement(isHead ? "th" : "td");
          cell.innerHTML = isHead ? "新列" : "<br>";
          const ref = tr.children[colIdx];
          if (ref) ref.after(cell);
          else tr.appendChild(cell);
        });
        scheduleSave();
      } else if (act === "del-col") {
        if (row.children.length <= 1) {
          showToast("至少保留 1 列");
          return;
        }
        activeTable.querySelectorAll("tr").forEach((tr) => {
          tr.children[colIdx]?.remove();
        });
        hide();
        scheduleSave();
      } else if (act === "del-table") {
        const victim = activeTable;
        const parent = victim.parentNode;
        const nextSibling = victim.nextSibling;
        victim.remove();
        hide();
        scheduleSave();
        showToast("已删除表格", "撤销", () => {
          if (parent && parent.isConnected) {
            parent.insertBefore(victim, nextSibling && nextSibling.parentNode === parent ? nextSibling : null);
            scheduleSave();
          }
        }, 6000);
      } else if (act.startsWith("align-")) {
        const align = act.slice(6);
        activeTable.querySelectorAll("tr").forEach((tr) => {
          const c = tr.children[colIdx];
          if (c) c.style.textAlign = align;
        });
        scheduleSave();
      }
    });

    // Tab / Shift+Tab 在表格单元格间跳转，末格自动追加新行
    editor.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const node = sel.anchorNode?.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode;
      const cell = node?.closest?.("td, th");
      if (!cell || !editor.contains(cell) || cell.closest(".widget-instance")) return;
      const table = cell.closest("table");
      if (!table) return;
      e.preventDefault();
      const allCells = Array.from(table.querySelectorAll("th, td"));
      const idx = allCells.indexOf(cell);
      const nextIdx = e.shiftKey ? idx - 1 : idx + 1;
      let target = allCells[nextIdx];
      if (!target && !e.shiftKey) {
        const tbody = table.querySelector("tbody") || table;
        const tr = document.createElement("tr");
        const cols = cell.parentElement.children.length;
        for (let i = 0; i < cols; i++) {
          const td = document.createElement("td");
          td.innerHTML = "<br>";
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
        target = tr.firstElementChild;
        scheduleSave();
      }
      if (target) {
        const range = document.createRange();
        range.selectNodeContents(target);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
        activeCell = target;
        activeTable = table;
      }
    });

    document.addEventListener("click", (e) => {
      if (!bar.hidden && !bar.contains(e.target) && !e.target.closest("table")) hide();
    });
  }

  // ================= P2-12: 代码块悬浮语言标签与复制按钮（零保存污染） =================
  function initCodeBlockCopy(editor, scheduleSave) {
    const btn = document.createElement("div");
    btn.className = "code-hover-bar";
    btn.hidden = true;
    btn.innerHTML =
      '<span class="code-hover-lang"></span>' +
      '<button type="button" class="code-copy-btn">复制</button>' +
      '<button type="button" class="code-del-btn" title="删除此代码块">删除</button>';
    document.body.appendChild(btn);
    const langEl = btn.querySelector(".code-hover-lang");
    const copyBtn = btn.querySelector(".code-copy-btn");
    const delBtn = btn.querySelector(".code-del-btn");
    let activePre = null;

    editor.addEventListener("pointerover", (e) => {
      const pre = e.target.closest("pre");
      if (!pre || !editor.contains(pre)) return;
      activePre = pre;
      const code = pre.querySelector("code");
      const lang = pre.dataset.lang || (code?.className.match(/language-([a-z0-9_+#.-]+)/i)?.[1] || "text");
      langEl.textContent = lang;
      const rect = pre.getBoundingClientRect();
      btn.hidden = false;
      btn.style.left = `${Math.max(8, rect.right - btn.offsetWidth - 8)}px`;
      btn.style.top = `${Math.max(8, rect.top + 6)}px`;
    });

    editor.addEventListener("pointerout", (e) => {
      const pre = e.target.closest("pre");
      if (!pre) return;
      const to = e.relatedTarget;
      if (to && (pre.contains(to) || btn.contains(to))) return;
      btn.hidden = true;
    });

    btn.addEventListener("mouseleave", () => { btn.hidden = true; });
    copyBtn.addEventListener("click", () => {
      if (!activePre) return;
      const text = (activePre.querySelector("code") || activePre).textContent || "";
      navigator.clipboard?.writeText(text).then(() => {
        showToast("已复制代码");
      }).catch(() => {
        showToast("复制失败，请手动选中复制");
      });
    });

    delBtn?.addEventListener("click", () => {
      if (!activePre) return;
      const victim = activePre;
      const parent = victim.parentNode;
      const nextSibling = victim.nextSibling;
      victim.remove();
      activePre = null;
      btn.hidden = true;
      if (typeof scheduleSave === "function") scheduleSave();
      showToast("已删除代码块", "撤销", () => {
        if (parent) {
          parent.insertBefore(victim, nextSibling && nextSibling.parentNode === parent ? nextSibling : null);
          if (typeof scheduleSave === "function") scheduleSave();
        }
      }, 6000);
    });
  }

  window.YYTEditorExtras = {
    initSlashMenu,
    initFindReplace,
    initTableEnhancements,
    initCodeBlockCopy
  };
})();
