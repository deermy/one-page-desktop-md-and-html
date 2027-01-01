/**
 * Mermaid 流程图按需动态加载与可视区懒渲染模块（window.YYTMermaid）
 * 启动时不同步加载 3.5MB 的 mermaid.min.js；仅在文档包含或插入流程图时加载。
 * 依赖：window.YYTUtils
 */
(function () {
  "use strict";

  const { escapeHtml } = window.YYTUtils;
  let loadPromise = null;
  let currentTheme = "light";
  let mermaidSeq = 0;
  let observer = null;

  function configureMermaid(theme) {
    currentTheme = theme === "dark" ? "dark" : "light";
    if (!window.mermaid) return;
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: currentTheme === "dark" ? "dark" : "neutral",
      themeVariables: { fontSize: "15px" },
      flowchart: { useMaxWidth: false, nodeSpacing: 46, rankSpacing: 52, padding: 18 }
    });
  }

  function ensureMermaidLoaded(theme) {
    if (theme) currentTheme = theme === "dark" ? "dark" : "light";
    if (window.mermaid) {
      configureMermaid(currentTheme);
      return Promise.resolve(true);
    }
    if (loadPromise) return loadPromise;

    loadPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "../vendor/mermaid.min.js";
      script.async = true;
      script.onload = () => {
        if (window.mermaid) configureMermaid(currentTheme);
        resolve(Boolean(window.mermaid));
      };
      script.onerror = () => {
        loadPromise = null;
        resolve(false);
      };
      document.head.appendChild(script);
    });
    return loadPromise;
  }

  async function renderMermaidBlock(block) {
    if (!block) return;
    const preview = block.querySelector(".mermaid-preview");
    const textarea = block.querySelector(".mermaid-source");
    const errBox = block.querySelector(".mermaid-error");
    if (!preview || !textarea) return;
    const code = textarea.value.trim();
    textarea.textContent = textarea.value;
    if (errBox) errBox.textContent = "";

    const loaded = await ensureMermaidLoaded(currentTheme);
    if (!loaded || !window.mermaid) {
      if (!preview.querySelector("svg")) {
        preview.innerHTML = `<pre style="text-align:left;margin:0;"><code>${escapeHtml(code)}</code></pre>`;
        if (errBox) errBox.textContent = "未加载 Mermaid 脚本（离线环境），当前仅显示源码。";
      }
      return;
    }
    if (!code) {
      preview.innerHTML = "";
      return;
    }
    try {
      mermaidSeq += 1;
      const { svg } = await window.mermaid.render(`mmd-svg-${Date.now()}-${mermaidSeq}`, code);
      preview.innerHTML = svg;
      // 注意：此处不要调用 scheduleSave()，否则打开/保存/切换页签后渲染 SVG 会误标脏状态
    } catch (err) {
      if (errBox) errBox.textContent = "流程图语法错误：" + (err.message || err);
    }
  }

  function getObserver() {
    if (observer || typeof IntersectionObserver !== "function") return observer;
    observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            observer.unobserve(entry.target);
            renderMermaidBlock(entry.target);
          }
        });
      },
      { rootMargin: "200px 0px" }
    );
    return observer;
  }

  function renderAllMermaid(editor, theme) {
    if (theme) currentTheme = theme === "dark" ? "dark" : "light";
    if (!editor) return;
    const blocks = Array.from(editor.querySelectorAll(".mermaid-block"));
    if (!blocks.length) return;
    if (window.mermaid) configureMermaid(currentTheme);

    const obs = getObserver();
    blocks.forEach((block) => {
      if (obs && !block.querySelector(".mermaid-preview svg")) {
        obs.observe(block);
      } else {
        renderMermaidBlock(block);
      }
    });
  }

  function insertMermaidBlock(editor, defaultCode, openEditor, scheduleSave) {
    const block = document.createElement("div");
    block.className = openEditor ? "mermaid-block editing" : "mermaid-block";
    block.contentEditable = "false";
    block.innerHTML =
      '<div class="mermaid-toolbar">' +
      '<button type="button" data-mmd="toggle">收起源码</button>' +
      '<button type="button" data-mmd="render">渲染</button>' +
      '<button type="button" class="del" data-mmd="del">删除</button></div>' +
      '<div class="mermaid-preview"></div>' +
      `<textarea class="mermaid-source" spellcheck="false">${escapeHtml(defaultCode)}</textarea>` +
      '<div class="mermaid-error"></div>';
    const p = document.createElement("p");
    p.innerHTML = "<br>";
    const sel = window.getSelection();
    let topBlock = null;
    if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
      let cur = sel.anchorNode.nodeType === Node.TEXT_NODE ? sel.anchorNode.parentElement : sel.anchorNode;
      while (cur && cur.parentElement && cur.parentElement !== editor) {
        cur = cur.parentElement;
      }
      if (cur && cur.parentElement === editor) topBlock = cur;
    }
    if (topBlock) {
      const frag = document.createDocumentFragment();
      frag.appendChild(block);
      frag.appendChild(p);
      const isEmptyP = topBlock.tagName === "P" && !(topBlock.textContent || "").trim() && !topBlock.querySelector("img, input");
      if (isEmptyP) topBlock.replaceWith(frag);
      else topBlock.after(frag);
    } else {
      editor.appendChild(block);
      editor.appendChild(p);
    }
    if (sel) {
      const range = document.createRange();
      range.setStart(p, 0);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    renderMermaidBlock(block);
    if (typeof scheduleSave === "function") scheduleSave();
  }

  window.YYTMermaid = {
    initMermaid: configureMermaid,
    ensureMermaidLoaded,
    renderMermaidBlock,
    renderAllMermaid,
    insertMermaidBlock
  };
})();
