(function () {
      const {
        escapeHtml,
        stripTags,
        hashString,
        sanitizeHtml,
        nowTimeStr,
        ensureLazyImages,
        compressDataUrl,
        hashedImageFilename
      } = window.YYTUtils;
      const {
        showToast,
        uiConfirm,
        uiPrompt,
        askCloseDirtyTab
      } = window.YYTDialogs;
      const {
        buildWidgetInstanceHtml,
        parseMarkdownFull,
        convertEditorToMarkdown: convertEditorToMdCore
      } = window.YYTMarkdown;

      const STORAGE_KEY = "notion_html_note_v1";
      const THEME_KEY = "notion_html_note_theme";
      const AUTO_SAVE_KEY = "yyt_auto_save_ms";

      const pageTitle = document.getElementById("pageTitle");
      const metaDate = document.getElementById("metaDate");
      const metaStatus = document.getElementById("metaStatus");
      const editor = document.getElementById("editor");
      const tocList = document.getElementById("tocList");
      const taskList = document.getElementById("taskList");
      const todoBadge = document.getElementById("todoCountBadge");
      const sidebar = document.getElementById("sidebar");
      const docBadge = document.getElementById("docBadge");
      const saveStatus = document.getElementById("saveStatus");
      const imgFileInput = document.getElementById("imgFileInput");
      const openHtmlInput = document.getElementById("openHtmlInput");
      const importMdInput = document.getElementById("importMdInput");
      const lightbox = document.getElementById("lightbox");
      const lightboxImg = document.getElementById("lightboxImg");
      const btnTheme = document.getElementById("btnTheme");
      const selToolbar = document.getElementById("selToolbar");
      const chkCompressExport = document.getElementById("chkCompressExport");
      const statWords = document.getElementById("statWords");
      const statReadTime = document.getElementById("statReadTime");
      const statTodos = document.getElementById("statTodos");
      const cmdModal = document.getElementById("cmdModal");
      const cmdInput = document.getElementById("cmdInput");
      const cmdList = document.getElementById("cmdList");

      let currentFilePath = null;
      let currentFileFormat = "html"; // "html" | "md"
      let isSaving = false;
      let sourceTemplateName = "";
      let defaultTemplateName = "Notion风格笔记.md";
      let currentNoteKey = "draft_" + Date.now().toString(36);
      let isDirty = false;
      let tabs = [];
      let activeTabId = "";
      let sessionSaveTimer = null;
      const tabBar = document.getElementById("tabBar");

      function makeTabId() {
        return "tab_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
      }

      function getActiveTab() {
        return tabs.find((t) => t.id === activeTabId) || null;
      }

      function syncActiveTabFromEditor() {
        const tab = getActiveTab();
        if (!tab) return;
        if (typeof isSourceMode !== "undefined" && isSourceMode && typeof syncSourceModeToEditor === "function") {
          syncSourceModeToEditor();
        }
        tab.title = pageTitle.textContent.trim() || "未命名笔记";
        tab.filePath = currentFilePath;
        tab.fileFormat = currentFileFormat;
        tab.sourceTemplate = sourceTemplateName;
        tab.noteKey = currentNoteKey;
        tab.dirty = isDirty;
        tab.payload = getCurrentPayload();
      }

      function renderTabBar() {
        if (!tabBar) return;
        const showTabs = tabs.length > 1;
        tabBar.hidden = !showTabs;
        document.body.classList.toggle("no-tab-bar", !showTabs);
        tabBar.innerHTML = "";
        if (!showTabs) return;
        tabs.forEach((tab) => {
          const el = document.createElement("div");
          el.className = `note-tab${tab.id === activeTabId ? " active" : ""}`;
          el.dataset.tabId = tab.id;
          el.setAttribute("role", "tab");
          el.setAttribute("aria-selected", tab.id === activeTabId ? "true" : "false");
          el.title = tab.filePath || (tab.sourceTemplate ? `模板：${tab.sourceTemplate}（未保存）` : "未保存草稿");

          const titleSpan = document.createElement("span");
          titleSpan.className = "note-tab-title";
          titleSpan.textContent = tab.title || "未命名笔记";
          el.appendChild(titleSpan);

          if (tab.dirty) {
            const dot = document.createElement("span");
            dot.className = "note-tab-dirty";
            dot.title = "有未写入文件的修改";
            el.appendChild(dot);
          }

          const closeBtn = document.createElement("button");
          closeBtn.type = "button";
          closeBtn.className = "note-tab-close";
          closeBtn.textContent = "×";
          closeBtn.title = "关闭页签";
          closeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            closeTab(tab.id);
          });
          el.appendChild(closeBtn);

          el.addEventListener("click", () => {
            if (tab.id !== activeTabId) switchTab(tab.id);
          });
          tabBar.appendChild(el);
        });

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "tab-add-btn";
        addBtn.textContent = "+";
        addBtn.title = "新建空白笔记页签";
        addBtn.addEventListener("click", () => createFromTemplate("空白笔记.md", true, true));
        tabBar.appendChild(addBtn);
      }

      function persistSessionNow() {
        syncActiveTabFromEditor();
        if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
          window.NoteHost.save_session({ activeTabId, tabs }).catch(() => {});
          return;
        }
        try {
          localStorage.setItem("notion_html_note_session_v1", JSON.stringify({ activeTabId, tabs }));
        } catch (e) {}
      }

      function schedulePersistSession() {
        clearTimeout(sessionSaveTimer);
        sessionSaveTimer = setTimeout(persistSessionNow, 400);
      }

      function switchTab(id) {
        const next = tabs.find((t) => t.id === id);
        if (!next) return;
        syncActiveTabFromEditor();
        if (findReplaceCtrl && typeof findReplaceCtrl.close === "function") findReplaceCtrl.close();
        activeTabId = next.id;
        currentFilePath = next.filePath || null;
        currentFileFormat = next.fileFormat || "html";
        sourceTemplateName = next.sourceTemplate || "";
        currentNoteKey = next.noteKey || ("draft_" + Date.now().toString(36));
        isDirty = Boolean(next.dirty);
        applyPayload(next.payload);
        if (typeof isSourceMode !== "undefined" && isSourceMode && typeof sourceEditor !== "undefined" && sourceEditor) {
          sourceEditor.value = convertEditorToMarkdown((src) => src);
        }
        updateSourceTplBadge();
        setStatus(isDirty ? "有未写入文件的修改" : (currentFilePath ? `已打开 [${currentFileFormat.toUpperCase()}]` : "模板已就绪"), isDirty ? "dirty" : "saved");
        renderTabBar();
        schedulePersistSession();
      }

      function addAndActivateTab(tabData) {
        if (activeTabId) syncActiveTabFromEditor();
        const id = tabData.id || makeTabId();
        const tab = {
          id,
          title: tabData.title || "未命名笔记",
          filePath: tabData.filePath || null,
          fileFormat: tabData.fileFormat || "html",
          sourceTemplate: tabData.sourceTemplate || "",
          noteKey: tabData.noteKey || ("draft_" + Date.now().toString(36)),
          dirty: Boolean(tabData.dirty),
          payload: tabData.payload || getCurrentPayload()
        };
        tabs.push(tab);
        activeTabId = id;
        currentFilePath = tab.filePath;
        currentFileFormat = tab.fileFormat;
        sourceTemplateName = tab.sourceTemplate;
        currentNoteKey = tab.noteKey;
        isDirty = tab.dirty;
        applyPayload(tab.payload);
        updateSourceTplBadge();
        renderTabBar();
        persistSessionNow();
      }

      // 通用提示 / 弹窗 / 关闭脏页签已拆分至 dialogs.js (window.YYTDialogs)

      // 自动编号：连续新建不会出现多个同名“示例笔记标题”
      function nextUntitledTitle(base = "未命名笔记") {
        const used = new Set(tabs.map((t) => (t.title || "").trim()));
        if (!used.has(base)) return base;
        let n = 1;
        while (used.has(`${base} ${n}`)) n += 1;
        return `${base} ${n}`;
      }

      async function closeTab(id) {
        const idx = tabs.findIndex((t) => t.id === id);
        if (idx < 0) return;
        if (id === activeTabId) syncActiveTabFromEditor();
        const tab = tabs[idx];
        if (tab.dirty) {
          const choice = await askCloseDirtyTab(tab.title || "未命名笔记");
          if (choice === "cancel") return;
          if (choice === "save") {
            if (id !== activeTabId) switchTab(id);
            await saveToFile(false);
            if (isDirty) return; // 用户取消了另存为或保存失败
          } else if (choice === "draft") {
            if (window.NoteHost && window.NoteHost.getBackend() !== "browser" && tab.payload) {
              await window.NoteHost.save_draft({ draftId: tab.noteKey, payload: tab.payload }).catch(() => {});
            }
            showToast(`已暂存「${tab.title}」到本地备份（未保存为文件）`);
          } else if (choice === "discard") {
            if (window.NoteHost && window.NoteHost.getBackend() !== "browser" && tab.noteKey?.startsWith("draft_")) {
              window.NoteHost.clear_draft({ draftId: tab.noteKey }).catch(() => {});
            }
          }
        }
        tabs.splice(idx, 1);
        if (!tabs.length) {
          activeTabId = "";
          await createFromTemplate("空白笔记.md", true, true);
          return;
        }
        if (id === activeTabId) {
          const next = tabs[Math.min(idx, tabs.length - 1)];
          activeTabId = "";
          switchTab(next.id);
        } else {
          renderTabBar();
          persistSessionNow();
        }
      }
      let saveTimer = null;
      let tocTimer = null;
      let statsTimer = null;
      let autoSaveDelayMs = Number(localStorage.getItem(AUTO_SAVE_KEY) ?? 450);
      if (!Number.isFinite(autoSaveDelayMs) || autoSaveDelayMs < 0) autoSaveDelayMs = 450;
      let lastTocSig = "";
      let lastTodoSig = "";
      let collapsedHeadings = new Set();
      let allTocCollapsed = false;

      function setStatus(text, state) {
        if (!saveStatus) return;
        saveStatus.textContent = text;
        if (state) saveStatus.dataset.state = state;
        else delete saveStatus.dataset.state;
      }

      // hashString / sanitizeHtml / nowTimeStr 已拆分至 utils.js (window.YYTUtils)
      function safeFilename(ext) {
        const base = (pageTitle.textContent.trim() || "note").replace(/[\\/:*?"<>|]/g, "_");
        return `${base}.${ext}`;
      }

      let currentTemplateStyle = "";

      function applyTemplateStyle(cssText) {
        currentTemplateStyle = (cssText || "").trim();
        let el = document.getElementById("activeTemplateStyle");
        if (!currentTemplateStyle) {
          if (el) el.remove();
          return;
        }
        if (!el) {
          el = document.createElement("style");
          el.id = "activeTemplateStyle";
          document.head.appendChild(el);
        }
        // 安全过滤：阻止 style 标签闭合逃逸
        el.textContent = currentTemplateStyle.replace(/<\/style/gi, "");
      }

      function serializeEditorBodyClean() {
        if (!editor.querySelector(".mermaid-preview svg")) return editor.innerHTML;
        const clone = editor.cloneNode(true);
        clone.querySelectorAll(".mermaid-preview").forEach((el) => { el.innerHTML = ""; });
        return clone.innerHTML;
      }

      function getCurrentPayload() {
        return {
          title: pageTitle.innerHTML,
          date: metaDate.innerHTML,
          status: metaStatus.innerHTML,
          body: serializeEditorBodyClean(),
          templateStyle: currentTemplateStyle,
          meta: {
            currentFilePath,
            currentFileFormat,
            sourceTemplateName,
            noteKey: currentNoteKey,
            dirty: isDirty
          }
        };
      }

      function applyPayload(data) {
        if (!data) return;
        applyTemplateStyle(data.templateStyle || "");
        if (data.title !== undefined) pageTitle.innerHTML = sanitizeHtml(data.title);
        if (data.date !== undefined) metaDate.innerHTML = sanitizeHtml(data.date);
        if (data.status !== undefined) metaStatus.innerHTML = sanitizeHtml(data.status);
        if (data.body !== undefined) editor.innerHTML = sanitizeHtml(data.body);
        ensureLazyImages(editor);
        editor.querySelectorAll(".widget-preview").forEach((el) => {
          el.setAttribute("contenteditable", "true");
          el.setAttribute("spellcheck", "false");
        });
        updateBadgeAndTitle();
        lastTocSig = "";
        lastTodoSig = "";
        try { rebuildTOC(); } catch (e) { console.error("rebuildTOC failed:", e); }
        try { rebuildTodos(); } catch (e) { console.error("rebuildTodos failed:", e); }
        try { updateStats(); } catch (e) { console.error("updateStats failed:", e); }
        try { renderAllMermaid(); } catch (e) { console.error("renderAllMermaid failed:", e); }
        renderRichDecorations();
        lastCommittedHtml = serializeEditorBodyClean();
        updateUndoRedoButtons();
      }

      // ensureLazyImages 已拆分至 utils.js

      function updateBadgeAndTitle() {
        const t = pageTitle.textContent.trim() || "无标题笔记";
        docBadge.textContent = t;
        document.title = t;
      }

      function countWords() {
        const text = (editor.textContent || "").trim();
        const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
        const words = (text.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
        return cjk + words;
      }

      function updateStats() {
        const total = countWords();
        const mins = Math.max(1, Math.ceil(total / 300));
        const pending = editor.querySelectorAll('.todo-item input[type="checkbox"]:not(:checked)').length;
        if (statWords) statWords.textContent = `字数 ${total.toLocaleString()}`;
        if (statReadTime) statReadTime.textContent = `阅读 ${mins} 分钟`;
        if (statTodos) statTodos.textContent = `待办 ${pending}`;
        if (todoBadge) todoBadge.textContent = String(pending);
      }

      function updateActiveTabMeta() {
        if (!tabBar || !activeTabId) return;
        const tab = getActiveTab();
        if (!tab) return;
        const el = tabBar.querySelector(`.note-tab[data-tab-id="${activeTabId}"]`);
        if (!el) { renderTabBar(); return; }
        const titleSpan = el.querySelector(".note-tab-title");
        if (titleSpan) titleSpan.textContent = tab.title || "未命名笔记";
        el.title = tab.filePath || (tab.sourceTemplate ? `模板：${tab.sourceTemplate}（未保存）` : "未保存草稿");
        let dot = el.querySelector(".note-tab-dirty");
        if (tab.dirty && !dot) {
          dot = document.createElement("span");
          dot.className = "note-tab-dirty";
          dot.title = "有未写入文件的修改";
          const closeBtn = el.querySelector(".note-tab-close");
          el.insertBefore(dot, closeBtn || null);
        } else if (!tab.dirty && dot) {
          dot.remove();
        }
      }

      const btnUndo = document.getElementById("btnUndo");
      const btnRedo = document.getElementById("btnRedo");
      const editorHistory = window.YYTHistory ? window.YYTHistory.createHistory(10) : null;
      let lastCommittedHtml = "";
      let isApplyingHistory = false;

      function updateUndoRedoButtons() {
        if (!editorHistory) return;
        const { undo, redo } = editorHistory.counts();
        if (btnUndo) {
          btnUndo.disabled = undo === 0;
          btnUndo.title = undo > 0 ? `回退（可回退 ${undo} 步，最多 10 步）` : "暂无可回退步骤";
        }
        if (btnRedo) {
          btnRedo.disabled = redo === 0;
          btnRedo.title = redo > 0 ? `前进（可前进 ${redo} 步）` : "暂无可前进步骤";
        }
      }

      function pushUndoSnapshot() {
        if (!editorHistory || isApplyingHistory) return;
        const cur = serializeEditorBodyClean();
        editorHistory.push(cur);
        lastCommittedHtml = cur;
        updateUndoRedoButtons();
      }

      function performUndo() {
        if (!editorHistory) return;
        const cur = serializeEditorBodyClean();
        const prev = editorHistory.undo(cur);
        if (prev === null) return;
        isApplyingHistory = true;
        editor.innerHTML = sanitizeHtml(prev);
        lastCommittedHtml = serializeEditorBodyClean();
        renderAllMermaid();
        renderRichDecorations();
        rebuildTOC();
        rebuildTodos();
        updateStats();
        isApplyingHistory = false;
        updateUndoRedoButtons();
        scheduleSave(true);
      }

      function performRedo() {
        if (!editorHistory) return;
        const cur = serializeEditorBodyClean();
        const next = editorHistory.redo(cur);
        if (next === null) return;
        isApplyingHistory = true;
        editor.innerHTML = sanitizeHtml(next);
        lastCommittedHtml = serializeEditorBodyClean();
        renderAllMermaid();
        renderRichDecorations();
        rebuildTOC();
        rebuildTodos();
        updateStats();
        isApplyingHistory = false;
        updateUndoRedoButtons();
        scheduleSave(true);
      }

      btnUndo?.addEventListener("mousedown", (e) => e.preventDefault());
      btnRedo?.addEventListener("mousedown", (e) => e.preventDefault());
      btnUndo?.addEventListener("click", performUndo);
      btnRedo?.addEventListener("click", performRedo);

      function renderRichDecorations() {
        try { window.YYTCodeHighlight?.highlightAllInEditor(editor); } catch (e) {}
        try { window.YYTMath?.renderAllMath(editor); } catch (e) {}
      }

      async function saveLocal() {
        try {
          if (typeof isSourceMode !== "undefined" && isSourceMode && typeof syncSourceModeToEditor === "function") {
            syncSourceModeToEditor();
          }
          const payload = getCurrentPayload();
          if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
            // 若当前笔记已绑定本地文件且开启了自动保存，直接静默写入原文件，彻底消除重启后反复提醒“未保存”
            if (isDirty && currentFilePath && autoSaveDelayMs > 0 && !isSaving) {
              await saveToFile(false, true);
              return;
            }
            if (isDirty) {
              window.NoteHost.save_draft({ draftId: currentNoteKey, payload }).catch(() => {});
            }
          } else {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
          }
          syncActiveTabFromEditor();
          updateActiveTabMeta();
          schedulePersistSession();
          setStatus(isDirty ? `已自动备份（仅本机） ${nowTimeStr()}` : `已保存到电脑 ${nowTimeStr()}`, isDirty ? "dirty" : "saved");
        } catch (err) {
          setStatus("草稿暂存失败（请立即保存文件）", "error");
        }
      }

      function scheduleSave(skipHistory = false) {
        isDirty = true;
        updateBadgeAndTitle();
        updateSourceTplBadge();
        clearTimeout(saveTimer);
        if (!skipHistory && !isApplyingHistory && editorHistory) {
          const curHtml = serializeEditorBodyClean();
          if (lastCommittedHtml && lastCommittedHtml !== curHtml) {
            editorHistory.push(lastCommittedHtml);
            updateUndoRedoButtons();
          }
          lastCommittedHtml = curHtml;
        }
        if (autoSaveDelayMs > 0) {
          setStatus("草稿暂存中...", "dirty");
          saveTimer = setTimeout(() => {
            saveLocal();
          }, autoSaveDelayMs);
        } else {
          setStatus("有未保存修改（自动保存已关闭）", "dirty");
        }
        clearTimeout(tocTimer);
        tocTimer = setTimeout(() => {
          const hSig = Array.from(editor.querySelectorAll("h1, h2, h3, h4, h5, h6")).map((h) => h.tagName + ":" + h.textContent).join("|");
          if (hSig !== lastTocSig) {
            lastTocSig = hSig;
            rebuildTOC();
          }
          const tSig = Array.from(editor.querySelectorAll(".todo-item")).map((t) => (t.querySelector("input")?.checked ? "1" : "0") + ":" + t.textContent).join("|");
          if (tSig !== lastTodoSig) {
            lastTodoSig = tSig;
            rebuildTodos();
          }
        }, 450);
        clearTimeout(statsTimer);
        statsTimer = setTimeout(updateStats, 260);
      }

      function loadLocal() {
        if (document.body.dataset.exported === "true") return;
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (!raw) return;
          applyPayload(JSON.parse(raw));
        } catch (e) {}
      }

      // ================= 自动保存间隔设置 =================
      const autoSaveVal = document.getElementById("autoSaveVal");
      const autoSavePresetBtns = Array.from(document.querySelectorAll("#autoSavePresets .width-preset-btn"));

      function formatAutoSaveLabel(ms) {
        if (!ms || ms <= 0) return "已关闭";
        if (ms < 1000) return "即时";
        if (ms >= 60000) return `${Math.round(ms / 60000)} 分钟`;
        return `${Math.round(ms / 1000)} 秒`;
      }

      function applyAutoSaveInterval(val, persist = false) {
        const ms = Math.max(0, Number(val) || 0);
        autoSaveDelayMs = ms;
        if (autoSaveVal) autoSaveVal.textContent = formatAutoSaveLabel(ms);
        autoSavePresetBtns.forEach((b) => {
          b.classList.toggle("active", Number(b.dataset.as) === ms);
        });
        if (persist) {
          try { localStorage.setItem(AUTO_SAVE_KEY, String(ms)); } catch (_) {}
          if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
            window.NoteHost.save_config({ autoSaveMs: ms }).catch(() => {});
          }
          if (ms === 0) {
            clearTimeout(saveTimer);
            showToast("已关闭自动保存（请记得手动 Ctrl+S）");
          } else {
            if (isDirty) {
              clearTimeout(saveTimer);
              saveTimer = setTimeout(() => { saveLocal(); }, ms);
            }
            showToast(`自动保存间隔已设为：${formatAutoSaveLabel(ms)}`);
          }
        }
      }

      autoSavePresetBtns.forEach((b) => {
        b.addEventListener("click", () => applyAutoSaveInterval(b.dataset.as, true));
      });
      applyAutoSaveInterval(autoSaveDelayMs, false);

      // ================= 目录大纲（支持章节折叠） =================
      function rebuildTOC() {
        const headings = Array.from(editor.querySelectorAll("h1, h2, h3, h4, h5, h6"));
        tocList.innerHTML = "";
        if (!headings.length) {
          const li = document.createElement("li");
          li.className = "toc-empty";
          li.innerHTML = '<div>还没有标题</div><button type="button" class="empty-action-btn" id="btnEmptyInsertH2">插入标题</button>';
          li.querySelector("#btnEmptyInsertH2")?.addEventListener("click", () => runInsertCmd("h2"));
          tocList.appendChild(li);
          return;
        }
        const usedIds = new Set();
        const nodes = headings.map((h, i) => {
          if (!h.id || usedIds.has(h.id)) {
            let candidate = `heading-${i}`;
            let n = 1;
            while (usedIds.has(candidate)) {
              candidate = `heading-${i}-${n++}`;
            }
            h.id = candidate;
          }
          usedIds.add(h.id);
          return { el: h, id: h.id, level: Number(h.tagName.slice(1)) };
        });

        let hideBelowLevel = null;
        nodes.forEach((n, i) => {
          if (hideBelowLevel !== null && n.level <= hideBelowLevel) {
            hideBelowLevel = null;
          }
          const hasChildren = i + 1 < nodes.length && nodes[i + 1].level > n.level;
          const isHidden = hideBelowLevel !== null;

          const li = document.createElement("li");
          li.className = `toc-item lvl-${n.level}${isHidden ? " hidden-child" : ""}`;

          const caret = document.createElement("button");
          caret.type = "button";
          caret.className = hasChildren ? "toc-caret" : "toc-caret spacer";
          const isCollapsed = collapsedHeadings.has(n.id);
          caret.textContent = isCollapsed ? "▸" : "▾";
          if (hasChildren) {
            caret.setAttribute("aria-expanded", isCollapsed ? "false" : "true");
            caret.title = isCollapsed ? "展开子标题" : "收起子标题";
            caret.addEventListener("click", (e) => {
              e.stopPropagation();
              if (collapsedHeadings.has(n.id)) collapsedHeadings.delete(n.id);
              else collapsedHeadings.add(n.id);
              rebuildTOC();
            });
          }

          const a = document.createElement("a");
          a.href = `#${n.id}`;
          a.textContent = n.el.textContent.trim() || `未命名标题 ${i + 1}`;
          a.addEventListener("click", (e) => {
            e.preventDefault();
            n.el.scrollIntoView({ behavior: "smooth", block: "start" });
          });

          li.appendChild(caret);
          li.appendChild(a);
          tocList.appendChild(li);

          if (hasChildren && isCollapsed && hideBelowLevel === null) {
            hideBelowLevel = n.level;
          }
        });
        updateActiveTocHeading();
      }

      const lineLevelBadge = document.getElementById("lineLevelBadge");
      const LEVEL_LABELS = {
        h1: "H1", h2: "H2", h3: "H3", h4: "H4", h5: "H5", h6: "H6",
        p: "正文", blockquote: "引用", li: "列表", pre: "代码", td: "表格", th: "表头"
      };

      function updateLineLevelBadge() {
        if (!lineLevelBadge) return;
        if (typeof isSourceMode !== "undefined" && isSourceMode) {
          lineLevelBadge.hidden = true;
          return;
        }
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !editor.contains(sel.anchorNode)) {
          lineLevelBadge.hidden = true;
          return;
        }
        let node = sel.anchorNode;
        if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
        const block = node?.closest?.("h1, h2, h3, h4, h5, h6, p, blockquote, li, pre, td, th, .todo-item");
        if (!block || !editor.contains(block)) {
          lineLevelBadge.hidden = true;
          return;
        }
        const label = block.classList.contains("todo-item") ? "待办" : (LEVEL_LABELS[block.tagName.toLowerCase()] || "正文");
        const rect = block.getBoundingClientRect();
        if (rect.top < 50 || rect.top > window.innerHeight - 36) {
          lineLevelBadge.hidden = true;
          return;
        }
        const editorRect = editor.getBoundingClientRect();
        lineLevelBadge.textContent = label;
        lineLevelBadge.style.left = `${Math.max(8, editorRect.left - 44)}px`;
        lineLevelBadge.style.top = `${Math.round(rect.top + Math.min(rect.height / 2 - 10, 12))}px`;
        lineLevelBadge.hidden = false;
      }

      let tocSpyRaf = null;
      function updateActiveTocHeading() {
        updateLineLevelBadge();
        if (!tocList) return;
        const headings = Array.from(editor.querySelectorAll("h1, h2, h3, h4, h5, h6"));
        if (!headings.length) return;
        let activeId = headings[0].id || "";

        // 优先根据光标所在位置定位所属章节，无光标在编辑区时退回滚动位置
        const sel = window.getSelection();
        if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) {
          const anchor = sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode;
          for (const h of headings) {
            if (h === anchor || h.contains(anchor) || (h.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING)) {
              activeId = h.id || activeId;
            } else {
              break;
            }
          }
        } else {
          const threshold = 130;
          for (const h of headings) {
            if (h.getBoundingClientRect().top <= threshold) {
              activeId = h.id || activeId;
            } else {
              break;
            }
          }
        }
        let matchedOne = false;
        tocList.querySelectorAll("a").forEach((a) => {
          const isActive = !matchedOne && Boolean(activeId) && a.getAttribute("href") === `#${activeId}`;
          if (isActive) matchedOne = true;
          a.classList.toggle("active", isActive);
        });
      }

      window.addEventListener("scroll", () => {
        if (tocSpyRaf) return;
        tocSpyRaf = requestAnimationFrame(() => {
          tocSpyRaf = null;
          updateActiveTocHeading();
        });
      }, { passive: true });

      document.getElementById("btnToggleAllToc").addEventListener("click", (e) => {
        allTocCollapsed = !allTocCollapsed;
        tocList.hidden = allTocCollapsed;
        e.target.textContent = allTocCollapsed ? "展开目录" : "收起目录";
      });

      // ================= 侧栏待办汇总面板 =================
      function rebuildTodos() {
        const items = Array.from(editor.querySelectorAll(".todo-item"));
        const pending = items.filter((el) => {
          const cb = el.querySelector('input[type="checkbox"]');
          if (cb) el.classList.toggle("done", cb.checked);
          return cb && !cb.checked;
        });
        taskList.innerHTML = "";
        todoBadge.textContent = String(pending.length);
        if (!pending.length) {
          taskList.innerHTML = '<li class="toc-empty">暂无未完成待办</li>';
          return;
        }
        pending.forEach((todoEl) => {
          const cb = todoEl.querySelector('input[type="checkbox"]');
          const text = (todoEl.textContent || "").trim() || "未命名待办";
          const li = document.createElement("li");
          li.className = "task-item";
          const box = document.createElement("input");
          box.type = "checkbox";
          box.addEventListener("click", (e) => {
            e.stopPropagation();
            if (cb) {
              cb.checked = box.checked;
              if (cb.checked) cb.setAttribute("checked", "");
              else cb.removeAttribute("checked");
              todoEl.classList.toggle("done", cb.checked);
              scheduleSave();
            }
          });
          const span = document.createElement("span");
          span.textContent = text;
          li.appendChild(box);
          li.appendChild(span);
          li.addEventListener("click", () => {
            todoEl.scrollIntoView({ behavior: "smooth", block: "center" });
          });
          taskList.appendChild(li);
        });
      }

      // ================= 排版与图片（escapeHtml 已拆分至 utils.js） =================

      function setBlockLevel(targetTag) {
        editor.focus();
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        let node = sel.anchorNode;
        if (node && node.nodeType === Node.TEXT_NODE) node = node.parentElement;
        if (node && node.closest && node.closest(".callout, .todo-item, .widget-instance, .mermaid-block")) {
          showToast("提示框 / 待办内不支持直接切换标题层级");
          return;
        }
        const block = node ? node.closest("h1, h2, h3, h4, h5, h6, p, div, blockquote") : null;
        const current = block && editor.contains(block) ? block.tagName.toLowerCase() : "p";
        const nextTag = (targetTag !== "p" && current === targetTag) ? "p" : targetTag;
        document.execCommand("formatBlock", false, nextTag.toUpperCase());
        scheduleSave();
        rebuildTOC();
      }

      const btnSelLevelToggle = document.getElementById("btnSelLevelToggle");
      const selLevelOptions = document.getElementById("selLevelOptions");

      function closeSelLevelOptions() {
        if (!selLevelOptions) return;
        selLevelOptions.hidden = true;
        if (btnSelLevelToggle) {
          btnSelLevelToggle.setAttribute("aria-expanded", "false");
          btnSelLevelToggle.textContent = "层级 ▾";
        }
      }

      function positionSelLevelOptions() {
        if (!selLevelOptions || selLevelOptions.hidden || !btnSelLevelToggle) return;
        const r = btnSelLevelToggle.getBoundingClientRect();
        const optsWidth = selLevelOptions.offsetWidth || 240;
        const left = Math.min(Math.max(r.left, 8), window.innerWidth - optsWidth - 8);
        const top = Math.max(8, r.top - 42);
        selLevelOptions.style.right = "auto";
        selLevelOptions.style.left = `${left}px`;
        selLevelOptions.style.top = `${top}px`;
      }

      function updateSelToolbar() {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) {
          selToolbar.classList.remove("open");
          closeSelLevelOptions();
          return;
        }
        const range = sel.getRangeAt(0);
        if (!editor.contains(range.commonAncestorContainer) || !sel.toString().trim()) {
          selToolbar.classList.remove("open");
          closeSelLevelOptions();
          return;
        }
        const rect = range.getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) {
          selToolbar.classList.remove("open");
          closeSelLevelOptions();
          return;
        }
        const startRange = range.cloneRange();
        startRange.collapse(true);
        const startRect = startRange.getBoundingClientRect();
        const anchorRect = (startRect && (startRect.left > 0 || startRect.top > 0)) ? startRect : rect;
        const barW = selToolbar.offsetWidth || 320;
        const left = Math.min(Math.max(anchorRect.left, 8), Math.max(8, window.innerWidth - barW - 8));
        const top = Math.max(anchorRect.top - 10, 56);
        selToolbar.style.left = `${left}px`;
        selToolbar.style.top = `${top}px`;
        selToolbar.classList.add("open");
        positionSelLevelOptions();
      }

      let resizeRaf = null;
      let wasNarrowWin = window.innerWidth <= 1024;
      function syncAutoCollapseForViewport() {
        const isNarrow = window.innerWidth <= 1024;
        if (isNarrow === wasNarrowWin) return;
        wasNarrowWin = isNarrow;
        if (isNarrow) {
          applySidebarCollapsed(true, false);
          if (insertBar) insertBar.classList.add("collapsed");
          if (typeof syncInsertBarToggleLabel === "function") syncInsertBarToggleLabel();
          if (typeof closeLevelOptions === "function") closeLevelOptions();
        } else {
          if (localStorage.getItem(SIDEBAR_KEY) !== "1") applySidebarCollapsed(false, false);
          if (insertBar && localStorage.getItem(INSERT_BAR_KEY) !== "1") insertBar.classList.remove("collapsed");
          if (typeof syncInsertBarToggleLabel === "function") syncInsertBarToggleLabel();
        }
      }
      document.addEventListener("selectionchange", updateSelToolbar);
      window.addEventListener("scroll", () => { if (selToolbar.classList.contains("open")) updateSelToolbar(); }, true);
      window.addEventListener("resize", () => {
        if (resizeRaf) return;
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          syncAutoCollapseForViewport();
          if (selToolbar.classList.contains("open")) updateSelToolbar();
          updateLineLevelBadge();
          if (levelOptions && !levelOptions.hidden && btnLevelToggle) {
            const rect = btnLevelToggle.getBoundingClientRect();
            levelOptions.style.top = `${Math.max(8, rect.top)}px`;
            levelOptions.style.right = `${Math.max(8, window.innerWidth - rect.left + 8)}px`;
          }
        });
      });

      btnSelLevelToggle?.addEventListener("mousedown", (e) => e.preventDefault());
      btnSelLevelToggle?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!selLevelOptions) return;
        const willOpen = selLevelOptions.hidden;
        selLevelOptions.hidden = !willOpen;
        btnSelLevelToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
        btnSelLevelToggle.textContent = willOpen ? "层级 ▴" : "层级 ▾";
        if (willOpen) positionSelLevelOptions();
      });
      selLevelOptions?.addEventListener("mousedown", (e) => { if (e.target.closest("button[data-sel-lvl]")) e.preventDefault(); });
      selLevelOptions?.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-sel-lvl]");
        if (!btn) return;
        setBlockLevel(btn.dataset.selLvl);
        closeSelLevelOptions();
        scheduleSave();
        updateSelToolbar();
      });
      document.addEventListener("click", (e) => {
        if (selLevelOptions && !selLevelOptions.hidden && !selLevelOptions.contains(e.target) && e.target !== btnSelLevelToggle) {
          closeSelLevelOptions();
        }
      });

      selToolbar.addEventListener("mousedown", (e) => { if (e.target.closest("button[data-fmt]")) e.preventDefault(); });
      selToolbar.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-fmt]");
        if (!btn) return;
        const fmt = btn.dataset.fmt;
        if (["p", "h1", "h2", "h3", "h4", "h5"].includes(fmt)) {
          setBlockLevel(fmt);
        } else if (fmt === "code") {
          const sel = window.getSelection();
          if (sel && sel.rangeCount && !sel.isCollapsed) {
            document.execCommand("insertHTML", false, `<code>${escapeHtml(sel.toString())}</code>`);
          }
        } else if (fmt === "hilite") {
          const isDark = document.documentElement.getAttribute("data-theme") === "dark";
          document.execCommand("hiliteColor", false, isDark ? "#5c4b18" : "#fbf3db");
        } else {
          document.execCommand(fmt, false, null);
        }
        scheduleSave();
        updateSelToolbar();
      });

      function findTopEditorBlock(node) {
        let cur = node && node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        while (cur && cur.parentElement && cur.parentElement !== editor) {
          cur = cur.parentElement;
        }
        return cur && cur.parentElement === editor ? cur : null;
      }

      function insertTopLevelNodes(nodes, focusEl, collapseToEnd) {
        if (!nodes.length) return;
        const sel = window.getSelection();
        let topBlock = null;
        if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
          topBlock = findTopEditorBlock(sel.anchorNode);
        }
        if (topBlock) {
          const frag = document.createDocumentFragment();
          nodes.forEach((n) => frag.appendChild(n));
          const isEmptyP = topBlock.tagName === "P" && !(topBlock.textContent || "").trim() && !topBlock.querySelector("img, input");
          if (isEmptyP) topBlock.replaceWith(frag);
          else topBlock.after(frag);
        } else {
          nodes.forEach((n) => editor.appendChild(n));
        }
        if (sel && focusEl && focusEl.nodeType === Node.ELEMENT_NODE) {
          const range = document.createRange();
          if (collapseToEnd) {
            range.selectNodeContents(focusEl);
            range.collapse(false);
          } else {
            range.setStart(focusEl, 0);
            range.collapse(true);
          }
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }

      function insertHtmlAtCursor(html) {
        pushUndoSnapshot();
        editor.focus();
        const isBlockHtml = /^\s*<(div|table|pre|blockquote|hr|figure|details|ul|ol|h[1-6])\b/i.test(html);
        const sel = window.getSelection();
        if (isBlockHtml) {
          const tmp = document.createElement("div");
          tmp.innerHTML = html;
          const nodes = Array.from(tmp.childNodes);
          if (!nodes.length) return;
          let lastEl = nodes[nodes.length - 1];
          // 若末尾不是空段落且不是普通段落，补一个空行，避免连续插入劈开上一块
          const isEmptyTrailingP = lastEl && lastEl.nodeType === Node.ELEMENT_NODE && lastEl.tagName === "P" && !(lastEl.textContent || "").trim() && !lastEl.querySelector("img, input");
          const isNonEmptyP = lastEl && lastEl.nodeType === Node.ELEMENT_NODE && lastEl.tagName === "P" && !isEmptyTrailingP;
          if (!isEmptyTrailingP && !isNonEmptyP) {
            const p = document.createElement("p");
            p.innerHTML = "<br>";
            nodes.push(p);
            lastEl = p;
          }
          insertTopLevelNodes(nodes, lastEl, isNonEmptyP);
        } else if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
          document.execCommand("insertHTML", false, html);
        } else {
          editor.insertAdjacentHTML("beforeend", html);
        }
        renderRichDecorations();
        scheduleSave();
      }

      function createImageFigure(dataUrl, width = "85%", captionText = "") {
        const figure = document.createElement("figure");
        figure.className = "img-block";
        figure.contentEditable = "false";

        const actions = document.createElement("div");
        actions.className = "img-actions";
        actions.innerHTML =
          '<button type="button" data-w="60%">60%</button>' +
          '<button type="button" data-w="80%">80%</button>' +
          '<button type="button" data-w="100%">100%</button>' +
          '<button type="button" class="del" data-del="1">删除</button>';

        const img = document.createElement("img");
        img.src = dataUrl;
        img.style.width = width;
        img.alt = captionText || "笔记图片";
        img.setAttribute("loading", "lazy");
        img.setAttribute("decoding", "async");

        const caption = document.createElement("figcaption");
        caption.contentEditable = "true";
        caption.textContent = captionText;

        figure.appendChild(actions);
        figure.appendChild(img);
        figure.appendChild(caption);

        const p = document.createElement("p");
        p.innerHTML = "<br>";
        insertTopLevelNodes([figure, p], p, false);
        scheduleSave();
      }

      function handleImageFiles(files) {
        Array.from(files).forEach((file) => {
          if (!file.type.startsWith("image/")) return;
          const reader = new FileReader();
          reader.onload = (ev) => createImageFigure(ev.target.result);
          reader.readAsDataURL(file);
        });
      }

      // 粘贴图片（支持截图直接 Ctrl+V；Ctrl+Shift+V 走纯文本；粘贴 Markdown 自动识别渲染）
      let pastePlainNext = false;
      function looksLikeMarkdown(text) {
        if (!text || text.length < 4) return false;
        const lines = text.replace(/\r\n/g, "\n").split("\n");
        let score = 0;
        for (const ln of lines) {
          if (/^#{1,6}\s+/.test(ln)) score += 2;
          else if (/^(`{3,}|~{3,})/.test(ln)) score += 2;
          else if (/^\|.*\|/.test(ln)) score += 2;
          else if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(ln)) score += 2;
          else if (/^\s*[-*+]\s+/.test(ln) || /^\s*\d+\.\s+/.test(ln)) score += 1;
          else if (/^>\s+/.test(ln)) score += 1;
          else if (/^<!--\s*widget:/.test(ln)) score += 3;
        }
        if (/\*\*[^*]+\*\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\)|`[^`]+`/.test(text)) score += 1;
        return score >= 2;
      }

      editor.addEventListener("paste", (e) => {
        if (pastePlainNext) {
          pastePlainNext = false;
          e.preventDefault();
          const text = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
          document.execCommand("insertText", false, text);
          scheduleSave();
          return;
        }
        const items = e.clipboardData && e.clipboardData.items;
        if (items) {
          const imageFiles = [];
          for (const item of items) {
            if (item.type.startsWith("image/")) {
              const f = item.getAsFile();
              if (f) imageFiles.push(f);
            }
          }
          if (imageFiles.length > 0) {
            e.preventDefault();
            handleImageFiles(imageFiles);
            return;
          }
        }
        // Smart Paste：在正文区粘贴含 Markdown 特征的纯文本时自动转换渲染
        const inRawInput = e.target && e.target.closest && e.target.closest("pre, code, .widget-source, .mermaid-source");
        if (!inRawInput) {
          const plain = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
          const htmlClip = (e.clipboardData && e.clipboardData.getData("text/html")) || "";
          if (!htmlClip && looksLikeMarkdown(plain)) {
            e.preventDefault();
            const parsed = parseMarkdownFull(plain, "");
            if (parsed.html) {
              insertHtmlAtCursor(sanitizeHtml(parsed.html));
              renderAllMermaid();
              rebuildTOC();
              showToast("已按 Markdown 格式智能粘贴（Ctrl+Shift+V 可粘贴纯文本）");
            }
          }
        }
      });

      editor.addEventListener("dragover", (e) => { e.preventDefault(); editor.classList.add("drag-over"); });
      editor.addEventListener("dragleave", () => editor.classList.remove("drag-over"));
      editor.addEventListener("drop", async (e) => {
        e.preventDefault();
        editor.classList.remove("drag-over");
        const files = Array.from(e.dataTransfer?.files || []);
        if (!files.length) return;
        const noteFiles = files.filter((f) => /\.(md|markdown|html|htm)$/i.test(f.name));
        const imgFiles = files.filter((f) => f.type.startsWith("image/"));
        if (noteFiles.length) {
          for (const nf of noteFiles) {
            const fmt = /\.(md|markdown)$/i.test(nf.name) ? "md" : "html";
            const text = await nf.text();
            const fallbackTitle = nf.name.replace(/\.[^.]+$/, "");
            const payload = parseOpenedContentToPayload(text, fmt, fallbackTitle);
            addAndActivateTab({
              title: stripTags(payload.title) || fallbackTitle,
              filePath: null,
              fileFormat: fmt,
              sourceTemplate: "",
              noteKey: "draft_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
              dirty: false,
              payload
            });
            showToast(`已在新页签打开「${nf.name}」`);
          }
        }
        if (imgFiles.length) handleImageFiles(imgFiles);
      });

      function getWidgetItemContainerAndEl(block, target) {
        const wid = block?.dataset.widgetId || "";
        const preview = block?.querySelector(".widget-preview");
        if (!preview) return null;
        if (wid === "kv-spec-table") {
          const tbody = preview.querySelector("tbody");
          if (!tbody) return null;
          const el = target?.closest?.("tr");
          return { container: tbody, el: el && tbody.contains(el) ? el : null };
        }
        if (wid === "step-timeline" || wid === "dual-column" || wid === "metric-strip") {
          const container = preview.firstElementChild;
          if (!container) return null;
          let cur = target;
          while (cur && cur.parentElement && cur.parentElement !== container) {
            cur = cur.parentElement;
          }
          return { container, el: cur && cur.parentElement === container ? cur : null };
        }
        return null;
      }

      function markSelectedWidgetItem(block, itemEl) {
        const preview = block?.querySelector(".widget-preview");
        if (!preview) return;
        preview.querySelectorAll('[data-wgt-selected="1"]').forEach((x) => x.removeAttribute("data-wgt-selected"));
        if (itemEl) itemEl.setAttribute("data-wgt-selected", "1");
      }

      function getCleanWidgetInnerHtml(preview) {
        if (!preview) return "";
        const clone = preview.cloneNode(true);
        clone.querySelectorAll("[data-wgt-selected]").forEach((x) => x.removeAttribute("data-wgt-selected"));
        return clone.innerHTML;
      }

      editor.addEventListener("click", (e) => {
        // 记住用户当前点选的小组件子项（用于按选中位置插入/删除）
        const hitPreview = e.target.closest(".widget-preview");
        if (hitPreview) {
          const hitBlock = hitPreview.closest(".widget-instance");
          const info = getWidgetItemContainerAndEl(hitBlock, e.target);
          if (info) markSelectedWidgetItem(hitBlock, info.el);
        }

        const wBtn = e.target.closest(".widget-toolbar button");
        if (wBtn) {
          const block = wBtn.closest(".widget-instance");
          if (!block) return;
          const action = wBtn.dataset.wgt;
          const wid = block.dataset.widgetId || "custom-widget";
          const src = block.querySelector(".widget-source");
          const preview = block.querySelector(".widget-preview");
          const syncWidgetSrc = () => {
            if (src && preview) {
              const clean = getCleanWidgetInnerHtml(preview);
              src.value = clean;
              src.textContent = clean;
            }
            scheduleSave();
          };
          const selectedEl = preview ? preview.querySelector('[data-wgt-selected="1"]') : null;
          if (action === "add-item" && preview) {
            if (wid === "step-timeline") {
              const container = preview.firstElementChild;
              if (container) {
                const row = document.createElement("div");
                row.style.cssText = "display:flex;align-items:flex-start;gap:10px;";
                row.innerHTML =
                  `<span style="display:inline-block;min-width:22px;height:22px;line-height:22px;text-align:center;border-radius:50%;background:var(--accent,#1F5FAF);color:#FFFEFB;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums;">1</span>` +
                  `<div style="font-size:14px;color:var(--text,#24221E);line-height:1.6;"><strong>新步骤</strong>：填写具体动作与验证点。</div>`;
                if (selectedEl && selectedEl.parentElement === container) selectedEl.after(row);
                else container.appendChild(row);
                Array.from(container.children).forEach((el, i, arr) => {
                  el.style.marginBottom = i < arr.length - 1 ? "8px" : "0";
                  const badge = el.querySelector("span");
                  if (badge) {
                    badge.textContent = String(i + 1);
                    badge.style.background = i === arr.length - 1 ? "var(--success,#2B7A62)" : "var(--accent,#1F5FAF)";
                  }
                });
                markSelectedWidgetItem(block, row);
                syncWidgetSrc();
              }
            } else if (wid === "kv-spec-table") {
              const tbody = preview.querySelector("tbody");
              if (tbody) {
                const tr = document.createElement("tr");
                tr.innerHTML =
                  '<td style="padding:8px 12px;border-bottom:1px solid var(--border,#ECE6DA);font-weight:600;color:var(--text,#24221E);">新参数</td>' +
                  '<td style="padding:8px 12px;border-bottom:1px solid var(--border,#ECE6DA);color:var(--accent,#1F5FAF);">默认值</td>' +
                  '<td style="padding:8px 12px;border-bottom:1px solid var(--border,#ECE6DA);color:var(--text-muted,#655F55);">补充说明</td>';
                if (selectedEl && selectedEl.parentElement === tbody) selectedEl.after(tr);
                else tbody.appendChild(tr);
                markSelectedWidgetItem(block, tr);
                syncWidgetSrc();
              }
            } else if (wid === "dual-column") {
              const grid = preview.firstElementChild;
              if (grid) {
                const n = grid.children.length + 1;
                const letter = String.fromCharCode(64 + Math.min(n, 26));
                const card = document.createElement("div");
                card.style.cssText = "border:1px solid var(--border,#DDD6C8);border-radius:8px;padding:12px 14px;background:var(--bg,#FFFEFB);";
                card.innerHTML =
                  `<div style="font-weight:700;color:var(--text,#24221E);margin-bottom:6px;">方案 ${letter}</div>` +
                  `<div style="font-size:14px;color:var(--text-muted,#655F55);line-height:1.6;">适用场景、优势与关键约束。</div>`;
                if (selectedEl && selectedEl.parentElement === grid) selectedEl.after(card);
                else grid.appendChild(card);
                grid.style.gridTemplateColumns = `repeat(${Math.min(n, 3)},minmax(0,1fr))`;
                markSelectedWidgetItem(block, card);
                syncWidgetSrc();
              }
            } else if (wid === "metric-strip") {
              const grid = preview.firstElementChild;
              if (grid) {
                const n = grid.children.length + 1;
                const colors = ["var(--accent,#1F5FAF)", "var(--success,#2B7A62)", "var(--accent-copper,#A45A22)", "var(--danger,#B54842)"];
                const col = colors[(n - 1) % colors.length];
                const card = document.createElement("div");
                card.style.cssText = "border:1px solid var(--border,#DDD6C8);border-radius:8px;padding:12px;background:var(--bg,#FFFEFB);text-align:center;";
                card.innerHTML =
                  `<div style="font-size:20px;font-weight:700;color:${col};font-variant-numeric:tabular-nums;">0</div>` +
                  `<div style="font-size:12px;color:var(--text-muted,#655F55);margin-top:2px;">指标 ${n}</div>`;
                if (selectedEl && selectedEl.parentElement === grid) selectedEl.after(card);
                else grid.appendChild(card);
                grid.style.gridTemplateColumns = `repeat(${Math.min(n, 4)},minmax(0,1fr))`;
                markSelectedWidgetItem(block, card);
                syncWidgetSrc();
              }
            }
          } else if (action === "remove-item" && preview) {
            if (wid === "step-timeline") {
              const container = preview.firstElementChild;
              if (container && container.children.length > 1) {
                const victim = (selectedEl && selectedEl.parentElement === container) ? selectedEl : container.lastElementChild;
                const nextSel = victim.nextElementSibling || victim.previousElementSibling;
                victim.remove();
                Array.from(container.children).forEach((el, i, arr) => {
                  el.style.marginBottom = i < arr.length - 1 ? "8px" : "0";
                  const badge = el.querySelector("span");
                  if (badge) {
                    badge.textContent = String(i + 1);
                    badge.style.background = i === arr.length - 1 ? "var(--success,#2B7A62)" : "var(--accent,#1F5FAF)";
                  }
                });
                markSelectedWidgetItem(block, nextSel);
                syncWidgetSrc();
              } else {
                showToast("至少保留 1 个步骤");
              }
            } else if (wid === "kv-spec-table") {
              const tbody = preview.querySelector("tbody");
              if (tbody && tbody.children.length > 1) {
                const victim = (selectedEl && selectedEl.parentElement === tbody) ? selectedEl : tbody.lastElementChild;
                const nextSel = victim.nextElementSibling || victim.previousElementSibling;
                victim.remove();
                markSelectedWidgetItem(block, nextSel);
                syncWidgetSrc();
              } else {
                showToast("至少保留 1 行参数");
              }
            } else if (wid === "dual-column" || wid === "metric-strip") {
              const grid = preview.firstElementChild;
              if (grid && grid.children.length > 1) {
                const victim = (selectedEl && selectedEl.parentElement === grid) ? selectedEl : grid.lastElementChild;
                const nextSel = victim.nextElementSibling || victim.previousElementSibling;
                victim.remove();
                const maxCols = wid === "metric-strip" ? 4 : 3;
                grid.style.gridTemplateColumns = `repeat(${Math.min(grid.children.length, maxCols)},minmax(0,1fr))`;
                markSelectedWidgetItem(block, nextSel);
                syncWidgetSrc();
              } else {
                showToast("至少保留 1 张卡片");
              }
            }
          } else if (action === "cycle-color" && preview) {
            const box = preview.firstElementChild;
            if (box) {
              const palettes = [
                { name: "蓝墨", fg: "var(--accent,#1F5FAF)", bg: "var(--bg-callout-blue,#F4F6FA)" },
                { name: "铜色", fg: "var(--accent-copper,#A45A22)", bg: "var(--bg-callout,#FAF4E6)" },
                { name: "墨绿", fg: "var(--success,#2B7A62)", bg: "var(--bg-callout-green,#EEF6F3)" },
                { name: "朱红", fg: "var(--danger,#B54842)", bg: "var(--bg-callout-danger,#FCF3F2)" }
              ];
              const cur = Number(box.dataset.paletteIdx || (wid === "risk-warning" ? 3 : 0));
              const next = (cur + 1) % palettes.length;
              const p = palettes[next];
              box.dataset.paletteIdx = String(next);
              box.style.borderLeftColor = p.fg;
              box.style.background = p.bg;
              const titleEl = box.firstElementChild;
              if (titleEl) titleEl.style.color = p.fg;
              syncWidgetSrc();
              showToast(`已切换为「${p.name}」配色`);
            }
          } else if (action === "dup") {
            const ver = block.dataset.widgetVer || "1";
            const inst = "w" + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
            const html = preview ? preview.innerHTML : (src ? src.value : "");
            const tmp = document.createElement("div");
            tmp.innerHTML = buildWidgetInstanceHtml(wid, ver, inst, html);
            const clone = tmp.firstElementChild;
            if (clone) {
              block.after(clone);
              scheduleSave();
              showToast("已在下方复制一份当前组件");
            }
          } else if (action === "toggle") {
            const willEdit = !block.classList.contains("editing");
            block.classList.toggle("editing", willEdit);
            wBtn.textContent = willEdit ? "收起源码" : "编辑源码";
            if (willEdit && src && preview) {
              src.value = preview.innerHTML;
              src.textContent = preview.innerHTML;
              src.style.height = "auto";
              src.style.height = `${Math.min(Math.max(src.scrollHeight + 4, 110), 420)}px`;
              src.focus();
            }
          } else if (action === "apply") {
            if (src && preview) {
              const cleaned = sanitizeHtml(src.value);
              preview.innerHTML = cleaned;
              src.value = cleaned;
              src.textContent = cleaned;
              block.classList.remove("editing");
              const tBtn = block.querySelector('[data-wgt="toggle"]');
              if (tBtn) tBtn.textContent = "编辑源码";
              scheduleSave();
              showToast("已应用小组件修改");
            }
          } else if (action === "save-widget") {
            const wid = block.dataset.widgetId || "custom-widget";
            const html = block.classList.contains("editing") && src ? src.value : (preview ? preview.innerHTML : "");
            uiPrompt("保存到小组件库的名称：", wid, "存为小组件").then((name) => {
              if (!name || !name.trim()) return;
              window.NoteHost.save_widget_from_snippet({ id: wid, name: name.trim(), html, pinned: true }).then((r) => {
                if (!r.ok) { showToast(r.error?.message || "保存小组件失败"); return; }
                showToast(`已存回小组件库：${r.data.widget.name}`);
                refreshWidgetLists();
              });
            });
          } else if (action === "del") {
            const parent = block.parentNode;
            const nextSibling = block.nextSibling;
            block.remove();
            scheduleSave();
            showToast("已移除该片段（不影响小组件库）", "撤销", () => {
              if (parent) {
                parent.insertBefore(block, nextSibling && nextSibling.parentNode === parent ? nextSibling : null);
                scheduleSave();
              }
            }, 6000);
          }
          return;
        }
        const mmdBtn = e.target.closest(".mermaid-toolbar button");
        if (mmdBtn) {
          const block = mmdBtn.closest(".mermaid-block");
          if (!block) return;
          const action = mmdBtn.dataset.mmd;
          if (action === "toggle") {
            block.classList.toggle("editing");
            mmdBtn.textContent = block.classList.contains("editing") ? "收起源码" : "编辑源码";
          } else if (action === "render") {
            renderMermaidBlock(block);
          } else if (action === "del") {
            block.remove();
            scheduleSave();
          }
          return;
        }
        const btn = e.target.closest(".img-actions button");
        if (btn) {
          const fig = btn.closest("figure.img-block");
          if (!fig) return;
          if (btn.dataset.del) {
            fig.remove();
            scheduleSave();
          } else if (btn.dataset.w) {
            const img = fig.querySelector("img");
            if (img) {
              img.style.width = btn.dataset.w;
              scheduleSave();
            }
          }
          return;
        }
        if (e.target.tagName === "IMG" && e.target.closest("figure.img-block")) {
          lightboxImg.src = e.target.src;
          lightbox.classList.add("open");
        }
      });

      lightbox.addEventListener("click", () => lightbox.classList.remove("open"));

      // ================= 图片压缩（compressDataUrl 已拆分至 utils.js） =================

      async function buildExportHtml(compressImages) {
        saveLocal();
        const clone = document.documentElement.cloneNode(true);
        const cloneBody = clone.querySelector("body");
        cloneBody.dataset.exported = "true";
        const st = clone.querySelector("#saveStatus");
        if (st) st.textContent = "已保存单文件副本";
        clone.querySelectorAll(".modal-mask").forEach((m) => m.classList.remove("open"));
        clone.querySelectorAll("img").forEach((im) => {
          im.setAttribute("loading", "lazy");
          im.setAttribute("decoding", "async");
        });
        if (compressImages) {
          const imgs = Array.from(clone.querySelectorAll("figure.img-block img"));
          for (const im of imgs) {
            im.src = await compressDataUrl(im.src);
          }
        }
        return "<!DOCTYPE html>\n" + clone.outerHTML;
      }

      // ================= 真正的文件保存 / 另存为 / 打开（接入 NoteHost） =================
      const statSourceTpl = document.getElementById("statSourceTpl");
      const btnTopOpenDir = document.getElementById("btnTopOpenDir");

      async function openCurrentNoteDir() {
        if (!currentFilePath) {
          showToast("当前笔记尚未保存为本地文件，请先点击「保存」选择存放位置。");
          return;
        }
        const backend = window.NoteHost ? await window.NoteHost.ready(1000) : "browser";
        if (backend === "browser") return;
        const res = await window.NoteHost.open_note_dir({ path: currentFilePath });
        if (!res.ok) showToast(res.error?.message || "无法打开所在文件夹");
      }

      btnTopOpenDir?.addEventListener("click", openCurrentNoteDir);

      function updateSourceTplBadge() {
        if (btnTopOpenDir) {
          if (currentFilePath) {
            btnTopOpenDir.hidden = false;
            btnTopOpenDir.title = `在文件夹中显示：${currentFilePath}`;
          } else {
            btnTopOpenDir.hidden = true;
          }
        }
        if (!statSourceTpl) return;
        const dirtyMark = isDirty ? " · 未写入文件" : "";
        if (currentFilePath) {
          const name = currentFilePath.split(/[\\/]/).pop();
          statSourceTpl.textContent = `${name} [${currentFileFormat.toUpperCase()}]${dirtyMark}`;
          statSourceTpl.title = currentFilePath;
        } else if (sourceTemplateName) {
          statSourceTpl.textContent = `模板：${sourceTemplateName}${dirtyMark || " · 未保存"}`;
          statSourceTpl.title = "首次保存会弹出另存为，不会修改模板文件";
        } else {
          statSourceTpl.textContent = isDirty ? "未保存（草稿已暂存）" : "未保存";
          statSourceTpl.title = "";
        }
      }

      async function buildCleanBodyHtml(compressImages) {
        const clone = editor.cloneNode(true);
        clone.querySelectorAll("img").forEach((im) => {
          im.setAttribute("loading", "lazy");
          im.setAttribute("decoding", "async");
        });
        if (compressImages) {
          const imgs = Array.from(clone.querySelectorAll("figure.img-block img"));
          for (const im of imgs) {
            im.src = await compressDataUrl(im.src);
          }
        }
        return sanitizeHtml(clone.innerHTML);
      }

      async function saveToFile(forceSaveAs = false, silent = false) {
        if (isSaving) return;
        isSaving = true;
        try {
        if (typeof syncSourceModeToEditor === "function" && isSourceMode) {
          syncSourceModeToEditor();
        }
        const backend = window.NoteHost ? await window.NoteHost.ready(1200) : "browser";
        const curTheme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";

        if (backend !== "browser") {
          // 默认保存为 Markdown (.md)：新笔记或已打开的 .md 都走 .md；只有明确打开的 .html 或点“另存为单个网页文件”才保存 HTML
          const shouldSaveAsMd = !forceSaveAs && !(currentFilePath && currentFileFormat === "html");
          if (shouldSaveAsMd) {
            const prevKey = currentNoteKey;
            const images = [];
            const md = convertEditorToMarkdown((src, idx) => {
              if (!src.startsWith("data:image/")) return src;
              const filename = hashedImageFilename(src, idx);
              images.push({ filename, dataUrl: src });
              return `assets/${filename}`;
            });
            const res = await window.NoteHost.save_markdown({
              path: currentFilePath && currentFileFormat === "md" ? currentFilePath : "",
              suggestedName: safeFilename("md"),
              markdown: md,
              images,
              title: pageTitle.textContent.trim() || "未命名笔记",
              sourceTemplate: sourceTemplateName
            });
            if (!res.ok) {
              if (res.error?.code === "ERR_CANCELLED") return;
              showToast(res.error?.message || "保存 Markdown 失败");
              return;
            }
            currentFilePath = res.data.path;
            currentFileFormat = "md";
            currentNoteKey = res.data.noteKey || currentNoteKey;
            isDirty = false;
            await window.NoteHost.clear_draft({ draftId: prevKey }).catch(() => {});
            await window.NoteHost.clear_draft({ draftId: currentNoteKey }).catch(() => {});
            syncActiveTabFromEditor();
            renderTabBar();
            persistSessionNow();
            updateSourceTplBadge();
            const parts = res.data.path.split(/[\\/]/);
            const shortLoc = parts.length >= 2 ? `${parts[parts.length - 2]} / ${parts[parts.length - 1]}` : res.data.path;
            setStatus(`已保存到：${shortLoc}`, "saved");
            if (!silent) showToast(`已保存到：${shortLoc}`, "在文件夹中显示", openCurrentNoteDir);
            refreshRecentList();
            return;
          }

          const prevKey = currentNoteKey;
          const bodyHtml = await buildCleanBodyHtml(chkCompressExport.checked);
          const hasMermaid = editor.querySelectorAll(".mermaid-block").length > 0;
          const targetPath = (!forceSaveAs && currentFilePath && currentFileFormat === "html") ? currentFilePath : "";
          const res = await window.NoteHost.save_note({
            path: targetPath,
            bodyHtml,
            title: pageTitle.textContent.trim() || "未命名笔记",
            date: metaDate.textContent.trim(),
            status: metaStatus.textContent.trim(),
            theme: curTheme,
            hasMermaid,
            suggestedName: safeFilename("html"),
            sourceTemplate: sourceTemplateName,
            sourcePath: currentFilePath || "",
            inlineMermaid: hasMermaid,
            templateStyle: currentTemplateStyle
          });
          if (!res.ok) {
            if (res.error?.code === "ERR_CANCELLED") return;
            showToast(res.error?.message || "保存失败");
            return;
          }
          currentFilePath = res.data.path;
          currentFileFormat = "html";
          currentNoteKey = res.data.noteKey || currentNoteKey;
          isDirty = false;
          // 清理旧的 draft_xxx 与新 file_xxx 草稿，彻底杜绝下次打开误报“未保存”
          await window.NoteHost.clear_draft({ draftId: prevKey }).catch(() => {});
          await window.NoteHost.clear_draft({ draftId: currentNoteKey }).catch(() => {});
          syncActiveTabFromEditor();
          renderTabBar();
          persistSessionNow();
          updateSourceTplBadge();
          const parts = res.data.path.split(/[\\/]/);
          const shortLoc = parts.length >= 2 ? `${parts[parts.length - 2]} / ${parts[parts.length - 1]}` : res.data.path;
          setStatus(`已保存到：${shortLoc}`, "saved");
          if (!silent) showToast(`已保存到：${shortLoc}`, "在文件夹中显示", openCurrentNoteDir);
          refreshRecentList();
          return;
        }

        // 纯浏览器降级：生成独立只读 HTML 下载
        const html = await buildExportHtml(chkCompressExport.checked);
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = safeFilename("html");
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(chkCompressExport.checked ? "已导出压缩 HTML" : "已导出原图 HTML", "saved");
        } finally {
          isSaving = false;
        }
      }

      function loadHtmlString(htmlText, options = {}) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlText, "text/html");
        const t = doc.querySelector("#pageTitle");
        const ed = doc.querySelector("#editor");
        const fallbackBody = doc.body ? doc.body.innerHTML : "";
        applyPayload({
          title: t ? t.innerHTML : (options.fallbackTitle || "导入的笔记"),
          date: doc.querySelector("#metaDate")?.innerHTML || new Date().toISOString().slice(0, 10),
          status: doc.querySelector("#metaStatus")?.innerHTML || "草稿",
          body: ed ? ed.innerHTML : fallbackBody
        });
        saveLocal();
        if (options.statusText) setStatus(options.statusText);
        else setStatus("已打开本地文件");
      }

      async function openLocalFile() {
        const backend = window.NoteHost ? await window.NoteHost.ready(1200) : "browser";
        if (backend !== "browser") {
          const res = await window.NoteHost.open_note_dialog();
          if (!res.ok) {
            if (res.error?.code === "ERR_CANCELLED") return;
            showToast(res.error?.message || "打开失败");
            return;
          }
          const existing = tabs.find((t) => t.filePath && t.filePath.toLowerCase() === res.data.path.toLowerCase());
          if (existing) {
            switchTab(existing.id);
            return;
          }
          const fmt = res.data.format === "md" ? "md" : "html";
          const fallbackTitle = res.data.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
          const payload = parseOpenedContentToPayload(res.data.content, fmt, fallbackTitle);
          addAndActivateTab({
            title: stripTags(payload.title) || fallbackTitle,
            filePath: res.data.path,
            fileFormat: fmt,
            sourceTemplate: "",
            noteKey: res.data.noteKey || ("file_" + hashString(res.data.path)),
            dirty: false,
            payload
          });
          setStatus(`已打开 [${fmt.toUpperCase()}]`, "saved");
          refreshRecentList();
          return;
        }
        openHtmlInput.value = "";
        openHtmlInput.click();
      }

      // stripTags 已拆分至 utils.js

      function parseOpenedContentToPayload(content, fmt, fallbackTitle) {
        if (fmt === "html") {
          const parser = new DOMParser();
          const doc = parser.parseFromString(content, "text/html");
          const t = doc.querySelector("#pageTitle");
          const ed = doc.querySelector("#editor");
          const tplStyle = Array.from(doc.querySelectorAll('style[data-template-style], style#template-style'))
            .map((s) => s.textContent || "")
            .join("\n")
            .trim();
          return {
            title: t ? t.innerHTML : escapeHtml(fallbackTitle || "未命名笔记"),
            date: doc.querySelector("#metaDate")?.innerHTML || new Date().toISOString().slice(0, 10),
            status: doc.querySelector("#metaStatus")?.innerHTML || "草稿",
            body: ed ? ed.innerHTML : (doc.body ? doc.body.innerHTML : "<p><br></p>"),
            templateStyle: tplStyle
          };
        }
        // Markdown 统一走完整解析器（支持 YAML、小组件、代码块、Mermaid、表格、待办、列表、引用、分割线）
        const parsed = parseMarkdownFull(content || "", fallbackTitle);
        return {
          title: escapeHtml(parsed.meta.title || fallbackTitle || "未命名笔记"),
          date: escapeHtml(parsed.meta.date || new Date().toISOString().slice(0, 10)),
          status: escapeHtml(parsed.meta.status || "草稿"),
          body: parsed.html || "<p><br></p>"
        };
      }

      openHtmlInput.addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        loadHtmlString(await file.text());
      });

      // ================= 导入 / 导出 Markdown（核心转换已拆分至 markdown.js） =================
      function convertEditorToMarkdown(imageResolver) {
        return convertEditorToMdCore({
          titleEl: pageTitle,
          dateEl: metaDate,
          statusEl: metaStatus,
          editorEl: editor,
          imageResolver
        });
      }

      async function exportMarkdown() {
        const backend = window.NoteHost ? await window.NoteHost.ready(1200) : "browser";
        if (backend !== "browser") {
          const images = [];
          const md = convertEditorToMarkdown((src, idx) => {
            if (!src.startsWith("data:image/")) return src;
            const filename = hashedImageFilename(src, idx);
            images.push({ filename, dataUrl: src });
            return `assets/${filename}`;
          });
          const res = await window.NoteHost.export_markdown({
            suggestedName: safeFilename("md"),
            markdown: md,
            images
          });
          if (!res.ok) {
            if (res.error?.code === "ERR_CANCELLED") return;
            showToast(res.error?.message || "导出 Markdown 失败");
            return;
          }
          setStatus(images.length ? `已导出 MD + ${images.length} 张图片到 assets/` : "已导出 Markdown");
          return;
        }

        const md = convertEditorToMarkdown((src) => src);
        const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = safeFilename("md");
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus("已导出 Markdown");
      }

      // mdInlineToHtml / parseMarkdownFull 已拆分至 markdown.js (window.YYTMarkdown)

      function importMarkdownString(raw) {
        const parsed = parseMarkdownFull(raw, pageTitle.textContent.trim() || "导入的笔记");
        applyPayload({
          title: escapeHtml(parsed.meta.title || pageTitle.textContent.trim() || "导入的笔记"),
          date: escapeHtml(parsed.meta.date || new Date().toISOString().slice(0, 10)),
          status: escapeHtml(parsed.meta.status || "草稿"),
          body: parsed.html || "<p><br></p>"
        });
        saveLocal();
        setStatus("已导入 Markdown");
      }

      document.getElementById("btnImportMd")?.addEventListener("click", () => {
        importMdInput.value = "";
        importMdInput.click();
      });
      importMdInput.addEventListener("change", async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        importMarkdownString(await f.text());
      });
      document.getElementById("btnExportMd").addEventListener("click", exportMarkdown);
      document.getElementById("btnOpenFile").addEventListener("click", openLocalFile);
      document.getElementById("btnSaveFile").addEventListener("click", () => saveToFile(false));
      document.getElementById("btnExport").addEventListener("click", () => saveToFile(true));
      document.getElementById("btnPrintPdf").addEventListener("click", () => window.print());

      // ================= Mermaid（已拆分至 mermaid_block.js，按需动态加载 + 可视区懒渲染） =================
      function initMermaid(theme) {
        if (window.YYTMermaid) window.YYTMermaid.initMermaid(theme);
      }

      async function renderMermaidBlock(block) {
        if (window.YYTMermaid) return window.YYTMermaid.renderMermaidBlock(block);
      }

      function renderAllMermaid() {
        if (window.YYTMermaid) window.YYTMermaid.renderAllMermaid(editor);
      }

      function insertMermaidBlock(defaultCode, openEditor = true) {
        if (window.YYTMermaid) window.YYTMermaid.insertMermaidBlock(editor, defaultCode, openEditor, scheduleSave);
      }

      // ================= 插入栏与主题 =================
      function runInsertCmd(cmd) {
        switch (cmd) {
          case "p": setBlockLevel("p"); break;
          case "h1": setBlockLevel("h1"); break;
          case "h2": setBlockLevel("h2"); break;
          case "h3": setBlockLevel("h3"); break;
          case "h4": setBlockLevel("h4"); break;
          case "h5": setBlockLevel("h5"); break;
          case "ul": {
            editor.focus();
            const sel = window.getSelection();
            const topBlock = sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode) ? findTopEditorBlock(sel.anchorNode) : null;
            if (topBlock && (topBlock.classList.contains("callout") || topBlock.classList.contains("todo-item") || topBlock.tagName === "BLOCKQUOTE")) {
              pushUndoSnapshot();
              const ul = document.createElement("ul");
              const li = document.createElement("li");
              li.innerHTML = "<br>";
              ul.appendChild(li);
              const p = document.createElement("p");
              p.innerHTML = "<br>";
              insertTopLevelNodes([ul, p], li, false);
            } else {
              document.execCommand("insertUnorderedList");
            }
            scheduleSave();
            break;
          }
          case "ol": {
            editor.focus();
            const sel = window.getSelection();
            const topBlock = sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode) ? findTopEditorBlock(sel.anchorNode) : null;
            if (topBlock && (topBlock.classList.contains("callout") || topBlock.classList.contains("todo-item") || topBlock.tagName === "BLOCKQUOTE")) {
              pushUndoSnapshot();
              const ol = document.createElement("ol");
              const li = document.createElement("li");
              li.innerHTML = "<br>";
              ol.appendChild(li);
              const p = document.createElement("p");
              p.innerHTML = "<br>";
              insertTopLevelNodes([ol, p], li, false);
            } else {
              document.execCommand("insertOrderedList");
            }
            scheduleSave();
            break;
          }
          case "todo": insertHtmlAtCursor('<div class="todo-item"><input type="checkbox" /><span>待办事项</span></div><p><br></p>'); break;
          case "quote": insertHtmlAtCursor("<blockquote>引用内容</blockquote><p><br></p>"); break;
          case "callout": insertHtmlAtCursor('<div class="callout yellow"><span class="callout-icon">📌</span><div class="callout-body">提示内容...</div></div><p><br></p>'); break;
          case "details": insertHtmlAtCursor('<details open><summary>折叠标题</summary><p>补充说明...</p></details><p><br></p>'); break;
          case "code": insertHtmlAtCursor("<pre><code>// 在此输入代码\n</code></pre><p><br></p>"); break;
          case "math": insertHtmlAtCursor('<div class="math-block" contenteditable="false" data-tex="E = mc^2"><span class="math-label">LaTeX</span><code class="math-tex">E = mc^2</code></div><p><br></p>'); break;
          case "table": insertHtmlAtCursor("<table><thead><tr><th>列 1</th><th>列 2</th><th>说明</th></tr></thead><tbody><tr><td>内容</td><td>内容</td><td>说明</td></tr></tbody></table><p><br></p>"); break;
          case "flowchart": insertMermaidBlock("flowchart LR\n  A[输入] --> B[处理] --> C[输出]", true); break;
          case "hr": insertHtmlAtCursor("<hr /><p><br></p>"); break;
        }
      }

      const insertBar = document.getElementById("insertBar");
      const btnToggleInsertBar = document.getElementById("btnToggleInsertBar");
      const INSERT_BAR_KEY = "notion_html_note_insert_bar_collapsed";
      function syncInsertBarToggleLabel() {
        if (!btnToggleInsertBar || !insertBar) return;
        const collapsed = insertBar.classList.contains("collapsed");
        btnToggleInsertBar.textContent = collapsed ? "‹ 排版" : "›";
        btnToggleInsertBar.title = collapsed ? "展开快捷排版栏" : "收起快捷排版栏";
      }
      if (insertBar && localStorage.getItem(INSERT_BAR_KEY) === "1") {
        insertBar.classList.add("collapsed");
      }
      syncInsertBarToggleLabel();
      btnToggleInsertBar?.addEventListener("mousedown", (e) => e.preventDefault());
      btnToggleInsertBar?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!insertBar) return;
        const collapsed = insertBar.classList.toggle("collapsed");
        syncInsertBarToggleLabel();
        if (collapsed && typeof closeLevelOptions === "function") closeLevelOptions();
        try { localStorage.setItem(INSERT_BAR_KEY, collapsed ? "1" : "0"); } catch (_) {}
      });
      const btnLevelToggle = document.getElementById("btnLevelToggle");
      const levelOptions = document.getElementById("levelOptions");
      if (levelOptions && levelOptions.parentElement !== document.body) {
        document.body.appendChild(levelOptions);
      }
      function closeLevelOptions() {
        if (!levelOptions) return;
        levelOptions.hidden = true;
        if (btnLevelToggle) {
          btnLevelToggle.setAttribute("aria-expanded", "false");
          btnLevelToggle.textContent = "层级 ▾";
        }
      }
      btnLevelToggle?.addEventListener("mousedown", (e) => e.preventDefault());
      levelOptions?.addEventListener("mousedown", (e) => { if (e.target.closest("button[data-cmd]")) e.preventDefault(); });
      levelOptions?.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-cmd]");
        if (!btn) return;
        runInsertCmd(btn.dataset.cmd);
        closeLevelOptions();
      });
      document.addEventListener("click", (e) => {
        if (levelOptions && !levelOptions.hidden && !levelOptions.contains(e.target) && e.target !== btnLevelToggle) {
          closeLevelOptions();
        }
      });
      btnLevelToggle?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!levelOptions) return;
        const willOpen = levelOptions.hidden;
        if (willOpen) {
          const rect = btnLevelToggle.getBoundingClientRect();
          levelOptions.style.top = `${Math.max(8, rect.top)}px`;
          levelOptions.style.right = `${Math.max(8, window.innerWidth - rect.left + 8)}px`;
        }
        levelOptions.hidden = !willOpen;
        btnLevelToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
        btnLevelToggle.textContent = willOpen ? "层级 ◂" : "层级 ▾";
      });
      document.querySelector(".insert-bar").addEventListener("mousedown", (e) => { if (e.target.closest("button[data-cmd]")) e.preventDefault(); });
      document.querySelector(".insert-bar").addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-cmd]");
        if (btn) {
          runInsertCmd(btn.dataset.cmd);
          if (levelOptions && btn.closest("#levelOptions")) {
            levelOptions.hidden = true;
            if (btnLevelToggle) {
              btnLevelToggle.setAttribute("aria-expanded", "false");
              btnLevelToggle.textContent = "层级 ▾";
            }
          }
        }
      });

      const sidebarBackdrop = document.getElementById("sidebarBackdrop");
      const toggleSidebarBtn = document.getElementById("toggleSidebar");
      const SIDEBAR_KEY = "yyt_sidebar_collapsed";
      function applySidebarCollapsed(collapsed, persist = false) {
        const isCollapsed = Boolean(collapsed);
        sidebar.classList.toggle("collapsed", isCollapsed);
        document.body.classList.toggle("sidebar-is-collapsed", isCollapsed);
        if (toggleSidebarBtn) {
          toggleSidebarBtn.title = isCollapsed ? "展开左侧边栏 (Ctrl+/)" : "收起左侧边栏 (Ctrl+/)";
        }
        if (sidebarBackdrop) sidebarBackdrop.classList.toggle("open", !isCollapsed && window.innerWidth <= 900);
        if (persist) {
          try { localStorage.setItem(SIDEBAR_KEY, isCollapsed ? "1" : "0"); } catch (_) {}
        }
      }
      function toggleSidebarDrawer() {
        applySidebarCollapsed(!sidebar.classList.contains("collapsed"), true);
      }
      toggleSidebarBtn?.addEventListener("mousedown", (e) => e.preventDefault());
      toggleSidebarBtn?.addEventListener("click", toggleSidebarDrawer);
      sidebarBackdrop?.addEventListener("click", () => applySidebarCollapsed(true, false));
      if (window.innerWidth <= 900 || localStorage.getItem(SIDEBAR_KEY) === "1") {
        applySidebarCollapsed(true, false);
      }
      document.getElementById("btnPickImg").addEventListener("click", () => { imgFileInput.value = ""; imgFileInput.click(); });
      imgFileInput.addEventListener("change", (e) => { if (e.target.files.length) handleImageFiles(e.target.files); });

      async function createFromTemplate(name, skipConfirm = false, openInNewTab = true) {
        if (!skipConfirm && !openInNewTab && isDirty) {
          const okDiscard = await uiConfirm(`当前笔记有未写入文件的修改，确定基于模板「${name}」新建笔记吗？`, "新建前确认");
          if (!okDiscard) return;
        }
        const backend = window.NoteHost ? await window.NoteHost.ready(1200) : "browser";
        if (backend !== "browser") {
          const res = await window.NoteHost.new_note_from_template({ name });
          if (!res.ok) {
            showToast(res.error?.message || "读取模板失败");
            return;
          }
          const fmt = res.data.format === "md" ? "md" : "html";
          const isBlank = name.includes("空白");
          const fallbackTitle = isBlank ? nextUntitledTitle("未命名笔记") : nextUntitledTitle("示例笔记");
          const payload = parseOpenedContentToPayload(res.data.content, fmt, fallbackTitle);
          if (isBlank) {
            payload.title = "";
            payload.status = "";
            payload.body = "<p><br></p>";
          } else if (stripTags(payload.title) === "示例笔记标题" || stripTags(payload.title) === "技术笔记标题") {
            payload.title = escapeHtml(fallbackTitle);
          }
          if (!stripTags(payload.date)) payload.date = new Date().toISOString().slice(0, 10);
          addAndActivateTab({
            title: stripTags(payload.title) || fallbackTitle,
            filePath: null,
            fileFormat: "md",
            sourceTemplate: res.data.sourceTemplate,
            noteKey: "draft_" + Date.now().toString(36),
            dirty: false,
            payload
          });
          setStatus("新笔记 · 还没保存到电脑", "");
          return;
        }
        const payload = {
          title: "新笔记",
          date: new Date().toISOString().slice(0, 10),
          status: "草稿",
          body: "<p>在此输入正文，或按 Ctrl+K 打开命令面板...</p>"
        };
        addAndActivateTab({
          title: "新笔记",
          filePath: null,
          fileFormat: "html",
          sourceTemplate: "",
          noteKey: "draft_" + Date.now().toString(36),
          dirty: false,
          payload
        });
        setStatus("已新建", "saved");
      }

      document.getElementById("btnNewBlank")?.addEventListener("click", () => {
        createFromTemplate("空白笔记.md", true, true);
      });
      document.getElementById("btnNew").addEventListener("click", () => {
        createFromTemplate(defaultTemplateName, true, true);
      });

      // 更多菜单快捷入口
      document.getElementById("btnOpenTplMenu")?.addEventListener("click", openTemplateModal);
      // btnOpenWidgetMenu 绑定放在 widgets_panel 初始化之后，避免 TDZ ReferenceError

      // ================= 悬浮小组件系统（已拆分至 widgets_panel.js） =================
      const { insertWidgetInstance, refreshWidgetLists, openWidgetModal } = window.YYTWidgetsPanel.initWidgetsPanel({
        insertHtmlAtCursor,
        scheduleSave
      });
      document.getElementById("btnOpenWidgetMenu")?.addEventListener("click", openWidgetModal);
      document.getElementById("btnToggleThemeMenu")?.addEventListener("click", () => btnTheme.click());

      // 正文宽度自定义（预设 + 滑块，持久化到 data/config.json）
      const pageWidthSlider = document.getElementById("pageWidthSlider");
      const pageWidthVal = document.getElementById("pageWidthVal");
      const widthPresetBtns = Array.from(document.querySelectorAll("#pageWidthPresets .width-preset-btn"));

      function applyPageWidth(val, persist = false) {
        const isFull = val === "full" || val === "100%";
        const num = isFull ? 1400 : Math.min(1400, Math.max(560, Number(val) || 780));
        const cssVal = isFull ? "100%" : `${num}px`;
        document.documentElement.style.setProperty("--page-max-width", cssVal);
        if (pageWidthSlider) pageWidthSlider.value = String(num);
        if (pageWidthVal) pageWidthVal.textContent = isFull ? "全宽" : `${num}px`;
        widthPresetBtns.forEach((b) => {
          const bw = b.dataset.w;
          b.classList.toggle("active", isFull ? bw === "full" : Number(bw) === num);
        });
        if (persist) {
          const savedVal = isFull ? "full" : num;
          localStorage.setItem("yyt_page_width", String(savedVal));
          if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
            window.NoteHost.save_config({ pageWidth: savedVal }).catch(() => {});
          }
          if ((localStorage.getItem("yyt_note_font_px") || "auto") === "auto") {
            applyUiZoom("auto", false);
          }
        }
      }

      pageWidthSlider?.addEventListener("input", () => applyPageWidth(pageWidthSlider.value, false));
      pageWidthSlider?.addEventListener("change", () => applyPageWidth(pageWidthSlider.value, true));
      widthPresetBtns.forEach((b) => {
        b.addEventListener("click", () => applyPageWidth(b.dataset.w, true));
      });

      // Markdown 正文字号（仅控制编辑区与源码区，不缩放系统 UI 外壳；支持按分辨率自动适配）
      const uiZoomSlider = document.getElementById("uiZoomSlider");
      const uiZoomVal = document.getElementById("uiZoomVal");
      const uiZoomPresetBtns = Array.from(document.querySelectorAll("#uiZoomPresets .width-preset-btn"));

      function detectRecommendedFontPx() {
        const winW = window.innerWidth || 1280;
        const scrW = Math.max(window.screen?.width || 0, winW);
        const sidebarOpen = sidebar && !sidebar.classList.contains("collapsed") && winW > 900;
        const availW = Math.max(420, winW - (sidebarOpen ? 296 : 0) - 140);
        const rawPageW = localStorage.getItem("yyt_page_width");
        const targetPageW = rawPageW === "full" ? availW : (Number(rawPageW) || 780);
        const effW = Math.min(availW, targetPageW);

        // 同时参考屏幕分辨率与实际正文可用宽度（保证一行字数舒适不拥挤）
        let px = 17;
        if (scrW >= 3200) px = 21;
        else if (scrW >= 2200) px = 19;

        if (effW < 580) px = Math.min(px, 14);
        else if (effW < 700) px = Math.min(px, 15);
        else if (effW < 820) px = Math.min(px, 17);
        else if (effW >= 1100 && scrW >= 2200) px = Math.max(px, 20);
        return Math.min(26, Math.max(10, px));
      }

      function applyUiZoom(val, persist = false) {
        const isAuto = val === "auto" || val === null || val === undefined || val === "";
        const rawNum = Number(val);
        // 兼容旧的百分比值（如 115 -> 约 19px），直接映射回 px
        const normalized = !isAuto && rawNum > 40 ? Math.round(17 * rawNum / 100) : rawNum;
        const px = isAuto
          ? detectRecommendedFontPx()
          : Math.min(26, Math.max(10, Math.round(normalized || 17)));
        document.documentElement.style.zoom = "";
        document.documentElement.style.setProperty("--note-font-size", `${px}px`);
        if (uiZoomSlider) uiZoomSlider.value = String(px);
        if (uiZoomVal) uiZoomVal.textContent = isAuto ? `自动 (${px}px)` : `${px}px`;
        uiZoomPresetBtns.forEach((b) => {
          b.classList.toggle("active", isAuto ? b.dataset.z === "auto" : Number(b.dataset.z) === px);
        });
        if (persist) {
          const saveVal = isAuto ? "auto" : px;
          try { localStorage.setItem("yyt_note_font_px", String(saveVal)); } catch (_) {}
          if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
            window.NoteHost.save_config({ uiZoom: saveVal }).catch(() => {});
          }
        }
      }

      uiZoomSlider?.addEventListener("input", () => applyUiZoom(uiZoomSlider.value, false));
      uiZoomSlider?.addEventListener("change", () => applyUiZoom(uiZoomSlider.value, true));
      uiZoomPresetBtns.forEach((b) => {
        b.addEventListener("click", () => applyUiZoom(b.dataset.z, true));
      });
      applyUiZoom(localStorage.getItem("yyt_note_font_px") || "auto", false);

      // 使用指南弹窗
      const helpModal = document.getElementById("helpModal");
      document.getElementById("btnHelpGuide")?.addEventListener("click", () => helpModal?.classList.add("open"));
      document.getElementById("btnCloseHelp")?.addEventListener("click", () => helpModal?.classList.remove("open"));
      helpModal?.addEventListener("click", (e) => { if (e.target === helpModal) helpModal.classList.remove("open"); });

      function applyTheme(theme) {
        if (theme === "dark") {
          document.documentElement.setAttribute("data-theme", "dark");
          btnTheme.textContent = "深色";
        } else {
          document.documentElement.removeAttribute("data-theme");
          btnTheme.textContent = "浅色";
        }
        initMermaid(theme);
        renderAllMermaid();
      }

      btnTheme.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        localStorage.setItem(THEME_KEY, next);
        if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
          window.NoteHost.save_config({ theme: next }).catch(() => {});
        }
        applyTheme(next);
      });

      chkCompressExport?.addEventListener("change", () => {
        if (window.NoteHost && window.NoteHost.getBackend() !== "browser") {
          window.NoteHost.save_config({ compressImagesOnExport: chkCompressExport.checked }).catch(() => {});
        }
      });

      window.addEventListener("beforeunload", () => {
        persistSessionNow();
        if (isDirty) saveLocal();
      });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          persistSessionNow();
          if (isDirty) saveLocal();
        }
      });

      // ================= Ctrl+K 命令面板 =================
      let cmdItems = [];
      let cmdActive = 0;

      let cachedRecent = [];

      function buildCommands() {
        const list = [
          { title: "新建空白笔记", meta: "新建", run: () => createFromTemplate("空白笔记.md", true, true) },
          { title: "保存文件", meta: "Ctrl+S", run: () => saveToFile(false) },
          { title: "保存为单个网页文件（离线可打开）", meta: chkCompressExport.checked ? "压缩图片" : "原图", run: () => saveToFile(true) },
          ...(currentFilePath ? [{ title: "在文件夹中显示当前笔记", meta: "文件", run: openCurrentNoteDir }] : []),
          { title: "打开电脑上的笔记", meta: "文件", run: openLocalFile },
          { title: "笔记样式（模板）", meta: "样式", run: openTemplateModal },
          { title: "小组件管理（悬浮栏）", meta: "组件", run: openWidgetModal },
          { title: "导出为 .md 纯文本", meta: "互通", run: exportMarkdown },
          { title: "导入 .md 纯文本", meta: "互通", run: () => { importMdInput.value = ""; importMdInput.click(); } },
          { title: "导出 PDF / 打印", meta: "排版优化", run: () => window.print() },
          { title: "切换浅色 / 深色主题", meta: "外观", run: () => btnTheme.click() },
          { title: "切换源码模式 / 所见即所得", meta: "Ctrl+E", run: () => toggleSourceMode() },
          { title: "查找 / 替换文本", meta: "Ctrl+F / Ctrl+H", run: () => findReplaceCtrl?.open(false) },
          { title: "切换专注模式", meta: "写作", run: () => { if (chkFocusMode) { chkFocusMode.checked = !chkFocusMode.checked; applyFocusMode(chkFocusMode.checked); } } },
          { title: "切换打字机模式", meta: "写作", run: () => { if (chkTypewriterMode) { chkTypewriterMode.checked = !chkTypewriterMode.checked; applyTypewriterMode(chkTypewriterMode.checked); } } },
          { title: "撤回上次操作", meta: "Undo", run: performUndo },
          { title: "重做操作", meta: "Redo", run: performRedo },
          { title: "使用指南", meta: "帮助", run: () => helpModal?.classList.add("open") },
          { title: "显隐侧栏", meta: "Ctrl+/", run: () => sidebar.classList.toggle("collapsed") },
          { title: "插入图片", meta: "插入", run: () => { imgFileInput.value = ""; imgFileInput.click(); } },
          { title: "插入待办事项", meta: "插入", run: () => runInsertCmd("todo") },
          { title: "插入提示框 (Callout)", meta: "插入", run: () => runInsertCmd("callout") },
          { title: "插入代码块", meta: "插入", run: () => runInsertCmd("code") },
          { title: "插入表格", meta: "插入", run: () => runInsertCmd("table") },
          { title: "插入流程图 (Mermaid)", meta: "插入", run: () => runInsertCmd("flowchart") },
          { title: "设为一级标题 H1", meta: "Alt+1", run: () => setBlockLevel("h1") },
          { title: "设为二级标题 H2", meta: "Alt+2", run: () => setBlockLevel("h2") },
          { title: "设为三级标题 H3", meta: "Alt+3", run: () => setBlockLevel("h3") },
          { title: "设为四级标题 H4", meta: "Alt+4", run: () => setBlockLevel("h4") },
          { title: "设为五级标题 H5", meta: "Alt+5", run: () => setBlockLevel("h5") }
        ];
        // 支持检索所有最近打开的笔记
        cachedRecent.filter((r) => r.exists).forEach((r) => {
          list.push({
            title: `打开笔记：${r.title || r.path.split(/[\\/]/).pop()}`,
            meta: r.path.split(/[\\/]/).slice(-2).join(" / "),
            run: async () => {
              const existing = tabs.find((t) => t.filePath && t.filePath.toLowerCase() === r.path.toLowerCase());
              if (existing) { switchTab(existing.id); return; }
              const res = await window.NoteHost.open_note_path({ path: r.path });
              if (!res.ok) { showToast(res.error?.message || "打开失败"); return; }
              const fmt = res.data.format === "md" ? "md" : "html";
              const fallback = r.title || r.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
              const payload = parseOpenedContentToPayload(res.data.content, fmt, fallback);
              addAndActivateTab({ title: stripTags(payload.title) || fallback, filePath: res.data.path, fileFormat: fmt, sourceTemplate: "", noteKey: res.data.noteKey, dirty: false, payload });
            }
          });
        });
        editor.querySelectorAll("h1, h2, h3, h4, h5, h6").forEach((h) => {
          list.push({
            title: `跳转：${h.textContent.trim() || "未命名标题"}`,
            meta: h.tagName,
            run: () => h.scrollIntoView({ behavior: "smooth", block: "start" })
          });
        });
        return list;
      }

      function renderCmdList() {
        const q = cmdInput.value.trim().toLowerCase();
        cmdItems = buildCommands().filter((c) => !q || c.title.toLowerCase().includes(q) || c.meta.toLowerCase().includes(q));
        cmdActive = 0;
        cmdList.innerHTML = "";
        if (!cmdItems.length) {
          cmdList.innerHTML = '<li class="toc-empty" style="padding:12px;">没有匹配的命令或标题</li>';
          return;
        }
        cmdItems.forEach((c, idx) => {
          const li = document.createElement("li");
          li.className = `cmd-item${idx === 0 ? " active" : ""}`;
          li.innerHTML = `<span>${escapeHtml(c.title)}</span><span class="cmd-meta">${escapeHtml(c.meta)}</span>`;
          li.addEventListener("click", () => {
            cmdModal.classList.remove("open");
            c.run();
          });
          cmdList.appendChild(li);
        });
      }

      function openCmdPalette() {
        cmdInput.value = "";
        renderCmdList();
        cmdModal.classList.add("open");
        cmdInput.focus();
      }

      document.getElementById("btnCmdPalette").addEventListener("click", openCmdPalette);

      const newMenuWrap = document.getElementById("newMenuWrap");
      const btnNewMenu = document.getElementById("btnNewMenu");
      const newMenu = document.getElementById("newMenu");
      function closeNewMenu() {
        if (!newMenu) return;
        newMenu.classList.remove("open");
        btnNewMenu.setAttribute("aria-expanded", "false");
      }
      if (btnNewMenu) {
        btnNewMenu.addEventListener("click", (e) => {
          e.stopPropagation();
          closeFileMenu();
          closeExportMenu();
          const open = newMenu.classList.toggle("open");
          btnNewMenu.setAttribute("aria-expanded", open ? "true" : "false");
        });
        newMenu.addEventListener("click", () => closeNewMenu());
      }

      // ================= 模板管理弹窗 & 最近打开 =================
      const tplModal = document.getElementById("tplModal");
      const tplList = document.getElementById("tplList");
      const recentList = document.getElementById("recentList");

      async function renderTemplateList() {
        if (!tplList || !window.NoteHost) return;
        const res = await window.NoteHost.list_templates();
        tplList.innerHTML = "";
        if (!res.ok) {
          tplList.innerHTML = `<li class="toc-empty" style="padding:12px;">${escapeHtml(res.error?.message || "无法读取模板")}</li>`;
          return;
        }
        const items = res.data || [];
        if (!items.length) {
          tplList.innerHTML = '<li class="toc-empty" style="padding:12px;">templates/ 目录暂无模板，点击上方「导入模板」添加。</li>';
          return;
        }
        items.forEach((it) => {
          const li = document.createElement("li");
          li.className = "tpl-item";
          const kb = (it.sizeBytes / 1024).toFixed(1);
          li.innerHTML =
            `<div class="tpl-item-info">` +
              `<div class="tpl-item-name">${escapeHtml(it.name)}${it.isDefault ? '<span class="tpl-badge">默认</span>' : ''}<span class="tpl-badge">${it.format.toUpperCase()}</span></div>` +
              `<div class="tpl-item-meta">${kb} KB · ${escapeHtml((it.updatedAt || "").replace("T", " ").slice(0, 16))}</div>` +
            `</div>` +
            `<div class="tpl-item-ops">` +
              `<button class="btn" data-tpl="use">使用</button>` +
              `${it.isDefault ? "" : '<button class="btn" data-tpl="default">设为默认</button>'}` +
              `<button class="btn" data-tpl="rename">重命名</button>` +
              `<button class="btn" data-tpl="del" style="color:var(--danger);">删除</button>` +
            `</div>`;
          li.querySelector('[data-tpl="use"]').addEventListener("click", async () => {
            tplModal.classList.remove("open");
            await createFromTemplate(it.name, false);
          });
          const defBtn = li.querySelector('[data-tpl="default"]');
          if (defBtn) {
            defBtn.addEventListener("click", async () => {
              defaultTemplateName = it.name;
              await window.NoteHost.save_config({ defaultTemplate: it.name });
              renderTemplateList();
              setStatus(`默认模板已设为：${it.name}`);
            });
          }
          li.querySelector('[data-tpl="rename"]').addEventListener("click", async () => {
            const newName = await uiPrompt("输入新的模板文件名：", it.name, "重命名模板");
            if (!newName || newName.trim() === it.name) return;
            const r = await window.NoteHost.rename_template({ oldName: it.name, newName: newName.trim() });
            if (!r.ok) { showToast(r.error?.message || "重命名失败"); return; }
            if (defaultTemplateName === it.name) defaultTemplateName = r.data.item.name;
            renderTemplateList();
          });
          li.querySelector('[data-tpl="del"]').addEventListener("click", async () => {
            const okDel = await uiConfirm(`确定删除模板「${it.name}」吗？（不会影响已生成的笔记文件）`, "删除模板");
            if (!okDel) return;
            const r = await window.NoteHost.delete_template({ name: it.name });
            if (!r.ok) { showToast(r.error?.message || "删除失败"); return; }
            defaultTemplateName = r.data.defaultTemplate || "";
            renderTemplateList();
          });
          tplList.appendChild(li);
        });
      }

      async function openTemplateModal() {
        await renderTemplateList();
        tplModal.classList.add("open");
      }

      document.getElementById("btnTemplates")?.addEventListener("click", openTemplateModal);
      document.getElementById("btnNewFromTpl")?.addEventListener("click", openTemplateModal);
      document.getElementById("btnCloseTpl")?.addEventListener("click", () => tplModal.classList.remove("open"));
      tplModal?.addEventListener("click", (e) => { if (e.target === tplModal) tplModal.classList.remove("open"); });

      document.getElementById("btnImportTpl")?.addEventListener("click", async () => {
        const res = await window.NoteHost.import_template();
        if (!res.ok) {
          if (res.error?.code === "ERR_CANCELLED") return;
          showToast(res.error?.message || "导入模板失败");
          return;
        }
        renderTemplateList();
        setStatus(`已导入模板：${res.data.item.name}`);
      });

      document.getElementById("btnSaveAsTpl")?.addEventListener("click", async () => {
        const suggested = (pageTitle.textContent.trim() || "新模板") + ".html";
        const name = await uiPrompt("输入要保存的模板文件名（存入 templates/）：", suggested, "当前存为模板");
        if (!name) return;
        const styleTag = currentTemplateStyle ? `<style data-template-style>${currentTemplateStyle.replace(/<\/style/gi, "")}</style>` : "";
        const html =
          `<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="UTF-8" /><title>${escapeHtml(pageTitle.textContent.trim() || "模板")}</title>${styleTag}</head>` +
          `<body><article class="page"><h1 class="page-title" id="pageTitle" contenteditable="true">${pageTitle.innerHTML}</h1>` +
          `<div class="page-meta"><span>日期：<span id="metaDate" contenteditable="true"></span></span><span>状态：<span id="metaStatus" contenteditable="true">草稿</span></span></div>` +
          `<section class="editor" id="editor" contenteditable="true" spellcheck="false">${editor.innerHTML}</section></article></body></html>\n`;
        const res = await window.NoteHost.save_as_template({ name: name.trim(), html, overwrite: false });
        if (!res.ok) { showToast(res.error?.message || "保存模板失败"); return; }
        renderTemplateList();
        setStatus(`已存为模板：${res.data.item.name}`);
      });

      document.getElementById("btnOpenTplDir")?.addEventListener("click", () => {
        window.NoteHost.open_templates_dir();
      });

      async function refreshRecentList() {
        if (!recentList || !window.NoteHost) return;
        const backend = await window.NoteHost.ready(1000);
        if (backend === "browser") return;
        const res = await window.NoteHost.list_recent();
        recentList.innerHTML = "";
        if (!res.ok || !res.data.length) {
          cachedRecent = [];
          recentList.innerHTML = '<li class="toc-empty"><div>暂无最近打开</div><button type="button" class="empty-action-btn" id="btnEmptyOpenFile">打开电脑上的笔记</button></li>';
          recentList.querySelector("#btnEmptyOpenFile")?.addEventListener("click", openLocalFile);
          return;
        }
        cachedRecent = res.data;
        res.data.slice(0, 8).forEach((it) => {
          const li = document.createElement("li");
          const btn = document.createElement("button");
          btn.className = `recent-item${it.exists ? "" : " missing"}`;
          btn.textContent = it.title || it.path.split(/[\\/]/).pop();
          btn.title = it.path;
          btn.addEventListener("click", async () => {
            if (!it.exists) { showToast(`文件已不存在：${it.path}`); return; }
            const existing = tabs.find((t) => t.filePath && t.filePath.toLowerCase() === it.path.toLowerCase());
            if (existing) {
              switchTab(existing.id);
              return;
            }
            const r = await window.NoteHost.open_note_path({ path: it.path });
            if (!r.ok) { showToast(r.error?.message || "打开失败"); return; }
            const fmt = r.data.format === "md" ? "md" : "html";
            const fallbackTitle = it.title || it.path.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
            const payload = parseOpenedContentToPayload(r.data.content, fmt, fallbackTitle);
            addAndActivateTab({
              title: stripTags(payload.title) || fallbackTitle,
              filePath: r.data.path,
              fileFormat: fmt,
              sourceTemplate: "",
              noteKey: r.data.noteKey || ("file_" + hashString(r.data.path)),
              dirty: false,
              payload
            });
            setStatus(`已打开 [${fmt.toUpperCase()}]`, "saved");
            refreshRecentList();
          });
          li.appendChild(btn);
          recentList.appendChild(li);
        });
      }

      const exportMenuWrap = document.getElementById("exportMenuWrap");
      const btnExportMenu = document.getElementById("btnExportMenu");
      const exportMenu = document.getElementById("exportMenu");
      function closeExportMenu() {
        if (!exportMenu) return;
        exportMenu.classList.remove("open");
        btnExportMenu?.setAttribute("aria-expanded", "false");
      }
      if (btnExportMenu && exportMenu) {
        btnExportMenu.addEventListener("click", (e) => {
          e.stopPropagation();
          closeNewMenu();
          closeFileMenu();
          const open = exportMenu.classList.toggle("open");
          btnExportMenu.setAttribute("aria-expanded", open ? "true" : "false");
        });
        exportMenu.addEventListener("click", (e) => {
          if (e.target.closest(".topbar-menu-check")) return;
          closeExportMenu();
        });
      }

      const fileMenuWrap = document.getElementById("fileMenuWrap");
      const btnFileMenu = document.getElementById("btnFileMenu");
      const fileMenu = document.getElementById("fileMenu");
      function closeFileMenu() {
        fileMenu.classList.remove("open");
        btnFileMenu.setAttribute("aria-expanded", "false");
      }
      btnFileMenu.addEventListener("click", (e) => {
        e.stopPropagation();
        closeNewMenu();
        closeExportMenu();
        const open = fileMenu.classList.toggle("open");
        btnFileMenu.setAttribute("aria-expanded", open ? "true" : "false");
      });
      fileMenu.addEventListener("click", (e) => {
        if (e.target.closest(".topbar-menu-check") || e.target.closest(".topbar-menu-width")) return;
        closeFileMenu();
      });
      document.addEventListener("click", (e) => {
        if (!fileMenuWrap.contains(e.target)) closeFileMenu();
        if (newMenuWrap && !newMenuWrap.contains(e.target)) closeNewMenu();
        if (exportMenuWrap && !exportMenuWrap.contains(e.target)) closeExportMenu();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          closeFileMenu();
          closeNewMenu();
          closeExportMenu();
          tplModal?.classList.remove("open");
        }
      });
      cmdModal.addEventListener("click", (e) => { if (e.target === cmdModal) cmdModal.classList.remove("open"); });
      cmdInput.addEventListener("input", renderCmdList);
      cmdInput.addEventListener("keydown", (e) => {
        if (!cmdItems.length) return;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          cmdActive = (cmdActive + 1) % cmdItems.length;
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          cmdActive = (cmdActive - 1 + cmdItems.length) % cmdItems.length;
        } else if (e.key === "Enter") {
          e.preventDefault();
          const item = cmdItems[cmdActive];
          cmdModal.classList.remove("open");
          item.run();
          return;
        } else {
          return;
        }
        cmdList.querySelectorAll(".cmd-item").forEach((el, i) => el.classList.toggle("active", i === cmdActive));
        cmdList.children[cmdActive]?.scrollIntoView({ block: "nearest" });
      });

      // ================= 全局快捷键 =================
      document.addEventListener("keydown", (e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (e.key === "Escape") {
          if (cmdModal.classList.contains("open")) cmdModal.classList.remove("open");
          else lightbox.classList.remove("open");
          return;
        }
        if (mod && e.key.toLowerCase() === "k") {
          e.preventDefault();
          openCmdPalette();
        } else if (mod && e.key.toLowerCase() === "s") {
          e.preventDefault();
          saveToFile(e.shiftKey);
        } else if (mod && !e.shiftKey && e.key.toLowerCase() === "e") {
          e.preventDefault();
          toggleSourceMode();
        } else if (mod && !e.shiftKey && e.key.toLowerCase() === "f") {
          e.preventDefault();
          findReplaceCtrl?.open(false);
        } else if (mod && !e.shiftKey && e.key.toLowerCase() === "h") {
          e.preventDefault();
          findReplaceCtrl?.open(true);
        } else if (mod && e.key === "/") {
          e.preventDefault();
          toggleSidebarDrawer();
        } else if (mod && e.shiftKey && e.key.toLowerCase() === "v") {
          pastePlainNext = true;
          setTimeout(() => { pastePlainNext = false; }, 100);
        } else if (e.altKey && !mod && ["1", "2", "3", "4", "5"].includes(e.key)) {
          e.preventDefault();
          setBlockLevel(`h${e.key}`);
        }
      });

      [pageTitle, metaDate, metaStatus, editor].forEach((el) => el.addEventListener("input", scheduleSave));
      editor.addEventListener("input", (e) => {
        if (e.target.classList && e.target.classList.contains("mermaid-source")) {
          e.target.textContent = e.target.value;
          scheduleSave();
          return;
        }
        if (e.target.classList && e.target.classList.contains("widget-source")) {
          e.target.textContent = e.target.value;
          e.target.style.height = "auto";
          e.target.style.height = `${Math.min(Math.max(e.target.scrollHeight + 4, 110), 420)}px`;
          scheduleSave();
          return;
        }
        const wPreview = e.target.closest && e.target.closest(".widget-preview");
        if (wPreview) {
          const block = wPreview.closest(".widget-instance");
          const src = block && block.querySelector(".widget-source");
          if (src) {
            src.value = wPreview.innerHTML;
            src.textContent = wPreview.innerHTML;
          }
          scheduleSave();
        }
      });
      editor.addEventListener("keydown", (e) => {
        if (!e.target.classList || !e.target.classList.contains("widget-source")) return;
        const block = e.target.closest(".widget-instance");
        if (!block) return;
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          block.querySelector('[data-wgt="apply"]')?.click();
        } else if (e.key === "Escape") {
          e.preventDefault();
          block.classList.remove("editing");
          const tBtn = block.querySelector('[data-wgt="toggle"]');
          if (tBtn) tBtn.textContent = "编辑源码";
        }
      });
      editor.addEventListener("change", (e) => {
        if (e.target.type === "checkbox") {
          if (e.target.checked) e.target.setAttribute("checked", "");
          else e.target.removeAttribute("checked");
          const todo = e.target.closest(".todo-item");
          if (todo) todo.classList.toggle("done", e.target.checked);
          scheduleSave();
        }
      });

      // 初始化：每次打开自动恢复上次的所有页签与当前笔记（每步独立容错）
      async function bootstrapApp() {
        const backend = window.NoteHost ? await window.NoteHost.ready(2000) : "browser";
        let initialTheme = localStorage.getItem(THEME_KEY) || "light";

        try {
          if (backend !== "browser") {
            const cfgRes = await window.NoteHost.get_config();
            if (cfgRes.ok && cfgRes.data) {
              defaultTemplateName = cfgRes.data.defaultTemplate || defaultTemplateName;
              if (cfgRes.data.theme) initialTheme = cfgRes.data.theme;
              if (typeof cfgRes.data.compressImagesOnExport === "boolean" && chkCompressExport) {
                chkCompressExport.checked = cfgRes.data.compressImagesOnExport;
              }
              if (cfgRes.data.pageWidth !== undefined) applyPageWidth(cfgRes.data.pageWidth, false);
              if (cfgRes.data.uiZoom !== undefined) applyUiZoom(cfgRes.data.uiZoom, false);
              if (cfgRes.data.autoSaveMs !== undefined) applyAutoSaveInterval(cfgRes.data.autoSaveMs, false);
            }

            const sessRes = await window.NoteHost.load_session();
            if (sessRes.ok && sessRes.data && Array.isArray(sessRes.data.tabs) && sessRes.data.tabs.length > 0) {
              tabs = sessRes.data.tabs;
              const target = tabs.find((t) => t.id === sessRes.data.activeTabId) || tabs[0];
              // 若带 filePath 且非脏状态，优先从磁盘重新读取最新内容，避免旧缓存覆盖外部修改
              if (target.filePath && !target.dirty) {
                const diskRes = await window.NoteHost.open_note_path({ path: target.filePath }).catch(() => null);
                if (diskRes && diskRes.ok && diskRes.data) {
                  const fmt = diskRes.data.format === "md" ? "md" : "html";
                  const fallback = target.title || target.filePath.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
                  target.payload = parseOpenedContentToPayload(diskRes.data.content, fmt, fallback);
                  target.fileFormat = fmt;
                  target.noteKey = diskRes.data.noteKey || target.noteKey;
                }
              }
              activeTabId = target.id;
              currentFilePath = target.filePath || null;
              currentFileFormat = target.fileFormat || "html";
              sourceTemplateName = target.sourceTemplate || "";
              currentNoteKey = target.noteKey || ("draft_" + Date.now().toString(36));
              isDirty = Boolean(target.dirty);
              applyPayload(target.payload);
              renderTabBar();
              if (isDirty && currentFilePath && autoSaveDelayMs > 0) {
                setStatus("正在自动保存上次修改...", "dirty");
                saveToFile(false, true).catch(() => {});
              } else {
                setStatus(isDirty ? "上次有未写入文件的修改" : (currentFilePath ? `已恢复上次笔记` : "已恢复上次草稿"), isDirty ? "dirty" : "saved");
              }
            } else {
              const draftRes = await window.NoteHost.load_latest_draft().catch(() => null);
              if (draftRes && draftRes.ok && draftRes.data && draftRes.data.payload) {
                addAndActivateTab({
                  title: stripTags(draftRes.data.payload.title) || "恢复的草稿",
                  filePath: draftRes.data.payload.meta?.currentFilePath || null,
                  fileFormat: draftRes.data.payload.meta?.currentFileFormat || "md",
                  sourceTemplate: draftRes.data.payload.meta?.sourceTemplateName || "",
                  noteKey: draftRes.data.draftId || ("draft_" + Date.now().toString(36)),
                  dirty: true,
                  payload: draftRes.data.payload
                });
                setStatus("已从本机草稿恢复", "dirty");
              } else {
                await createFromTemplate(defaultTemplateName, true, true);
              }
            }
            refreshRecentList();
          } else {
            loadLocal();
            ensureLazyImages(editor);
            addAndActivateTab({
              title: pageTitle.textContent.trim() || "未命名笔记",
              payload: getCurrentPayload(),
              dirty: false
            });
          }
        } catch (err) {
          console.error("bootstrapApp error:", err);
          setStatus("初始化遇到异常，已降级加载", "error");
        }

        try { applyTheme(initialTheme); } catch (e) { console.error("applyTheme failed:", e); }
        try { updateBadgeAndTitle(); } catch (e) { console.error("updateBadgeAndTitle failed:", e); }
        try { rebuildTOC(); } catch (e) { console.error("rebuildTOC failed:", e); }
        try { rebuildTodos(); } catch (e) { console.error("rebuildTodos failed:", e); }
        try { updateStats(); } catch (e) { console.error("updateStats failed:", e); }
        try { updateSourceTplBadge(); } catch (e) { console.error("updateSourceTplBadge failed:", e); }
        try { renderTabBar(); } catch (e) { console.error("renderTabBar failed:", e); }
      }

      // ================= P0-5 源码模式 / P2-11 专注与打字机模式 / 模块化增强接入 =================
      const sourceEditor = document.getElementById("sourceEditor");
      const btnToggleSourceMode = document.getElementById("btnToggleSourceMode");
      const chkFocusMode = document.getElementById("chkFocusMode");
      const chkTypewriterMode = document.getElementById("chkTypewriterMode");
      const FOCUS_KEY = "yyt_focus_mode";
      const TYPEWRITER_KEY = "yyt_typewriter_mode";
      let isSourceMode = false;

      function syncSourceModeToEditor() {
        if (!sourceEditor) return;
        const parsed = parseMarkdownFull(sourceEditor.value || "", pageTitle.textContent.trim() || "未命名笔记");
        if (parsed.meta.title) pageTitle.textContent = parsed.meta.title;
        if (parsed.meta.date) metaDate.textContent = parsed.meta.date;
        if (parsed.meta.status) metaStatus.textContent = parsed.meta.status;
        editor.innerHTML = sanitizeHtml(parsed.html || "<p><br></p>");
        ensureLazyImages(editor);
        renderAllMermaid();
        renderRichDecorations();
        rebuildTOC();
        rebuildTodos();
        updateStats();
        updateBadgeAndTitle();
      }

      function toggleSourceMode(forceState) {
        if (!sourceEditor) {
          showToast("未找到源码编辑框");
          return;
        }
        const next = typeof forceState === "boolean" ? forceState : !isSourceMode;
        if (next === isSourceMode) return;
        try {
          if (next) {
            if (findReplaceCtrl && typeof findReplaceCtrl.close === "function") findReplaceCtrl.close();
            const md = convertEditorToMarkdown((src) => src);
            sourceEditor.value = md;
            isSourceMode = true;
            document.body.classList.add("source-mode");
            sourceEditor.hidden = false;
            editor.hidden = true;
            if (insertBar) insertBar.hidden = true;
            sourceEditor.focus();
            if (btnToggleSourceMode) btnToggleSourceMode.textContent = "预览模式";
            showToast("已进入 Markdown 源码模式（Ctrl+E 返回所见即所得）");
          } else {
            syncSourceModeToEditor();
            isSourceMode = false;
            document.body.classList.remove("source-mode");
            sourceEditor.hidden = true;
            editor.hidden = false;
            if (insertBar) insertBar.hidden = false;
            editor.focus();
            if (btnToggleSourceMode) btnToggleSourceMode.textContent = "源码模式";
          }
        } catch (err) {
          console.error("toggleSourceMode error:", err);
          showToast("切换源码模式失败：" + (err && err.message ? err.message : err));
        }
      }

      btnToggleSourceMode?.addEventListener("click", () => toggleSourceMode());
      sourceEditor?.addEventListener("input", () => {
        scheduleSave();
      });

      function updateFocusBlockHighlight() {
        if (!document.body.classList.contains("focus-mode")) return;
        editor.querySelectorAll(".focus-block").forEach((el) => el.classList.remove("focus-block"));
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return;
        let node = sel.anchorNode;
        if (!node || !editor.contains(node)) return;
        if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
        while (node && node.parentElement && node.parentElement !== editor) {
          node = node.parentElement;
        }
        if (node && node.parentElement === editor) node.classList.add("focus-block");
      }

      function scrollCaretToCenter() {
        if (!document.body.classList.contains("typewriter-mode")) return;
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !editor.contains(sel.anchorNode)) return;
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (!rect || (rect.top === 0 && rect.bottom === 0)) return;
        const targetY = window.innerHeight * 0.45;
        const diff = rect.top - targetY;
        if (Math.abs(diff) > 32) {
          window.scrollBy({ top: diff, behavior: "smooth" });
        }
      }

      function applyFocusMode(on) {
        document.body.classList.toggle("focus-mode", Boolean(on));
        if (chkFocusMode) chkFocusMode.checked = Boolean(on);
        try { localStorage.setItem(FOCUS_KEY, on ? "1" : "0"); } catch (_) {}
        if (on) updateFocusBlockHighlight();
        else editor.querySelectorAll(".focus-block").forEach((el) => el.classList.remove("focus-block"));
      }

      function applyTypewriterMode(on) {
        document.body.classList.toggle("typewriter-mode", Boolean(on));
        if (chkTypewriterMode) chkTypewriterMode.checked = Boolean(on);
        try { localStorage.setItem(TYPEWRITER_KEY, on ? "1" : "0"); } catch (_) {}
        if (on) scrollCaretToCenter();
      }

      chkFocusMode?.addEventListener("change", () => applyFocusMode(chkFocusMode.checked));
      chkTypewriterMode?.addEventListener("change", () => applyTypewriterMode(chkTypewriterMode.checked));
      if (localStorage.getItem(FOCUS_KEY) === "1") applyFocusMode(true);
      if (localStorage.getItem(TYPEWRITER_KEY) === "1") applyTypewriterMode(true);

      let selChangeRaf = null;
      document.addEventListener("selectionchange", () => {
        updateFocusBlockHighlight();
        if (selChangeRaf) return;
        selChangeRaf = requestAnimationFrame(() => {
          selChangeRaf = null;
          updateActiveTocHeading();
        });
      });

      // 供 Python 宿主 closing 事件同步取回当前状态并落盘草稿/会话，避免关闭丢失最后一次编辑
      window.__YYT_FLUSH_ON_CLOSE__ = () => {
        try {
          if (typeof isSourceMode !== "undefined" && isSourceMode && typeof syncSourceModeToEditor === "function") {
            syncSourceModeToEditor();
          }
          syncActiveTabFromEditor();
          return {
            dirty: Boolean(isDirty),
            draftId: currentNoteKey,
            payload: getCurrentPayload(),
            session: { activeTabId, tabs }
          };
        } catch (e) {
          return null;
        }
      };
      editor.addEventListener("keyup", scrollCaretToCenter);

      // 初始化增强模块（实时输入触发 / 键盘语义 / 斜杠命令 / 查找替换 / 表格工具条 / 代码复制）
      if (window.YYTLiveInput) {
        window.YYTLiveInput.initLiveInput(editor, {
          scheduleSave,
          rebuildTOC,
          insertMermaidBlock
        });
      }
      let findReplaceCtrl = null;
      if (window.YYTEditorExtras) {
        window.YYTEditorExtras.initSlashMenu(editor, { runInsertCmd, insertWidgetInstance });
        findReplaceCtrl = window.YYTEditorExtras.initFindReplace(editor, scheduleSave, pushUndoSnapshot);
        window.YYTEditorExtras.initTableEnhancements(editor, scheduleSave);
        window.YYTEditorExtras.initCodeBlockCopy(editor, scheduleSave);
      }

      editor.addEventListener("focusout", (e) => {
        const pre = e.target && e.target.closest && e.target.closest("pre");
        if (pre && window.YYTCodeHighlight) {
          setTimeout(() => window.YYTCodeHighlight.highlightPre(pre), 0);
        }
      });

      try { window.lucide?.createIcons(); } catch (e) {}
      bootstrapApp();
    })();