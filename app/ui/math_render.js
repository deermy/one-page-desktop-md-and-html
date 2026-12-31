/**
 * 数学公式渲染模块（window.YYTMath）
 * 优先使用离线 KaTeX（若页面已加载 window.katex）；否则使用零依赖 LaTeX -> HTML/Unicode 轻量渲染器。
 * 原始 LaTeX 始终保存在 data-tex 属性中，导出 Markdown 完全无损。
 * 依赖：window.YYTUtils
 */
(function () {
  "use strict";

  const { escapeHtml } = window.YYTUtils;

  const SYMBOLS = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
    zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ",
    mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ",
    upsilon: "υ", phi: "φ", varphi: "ϕ", chi: "χ", psi: "ψ", omega: "ω",
    Alpha: "Α", Beta: "Β", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ",
    Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
    infty: "∞", sum: "∑", prod: "∏", int: "∫", partial: "∂", nabla: "∇",
    pm: "±", mp: "∓", times: "×", div: "÷", cdot: "·", star: "⋆",
    le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠",
    approx: "≈", equiv: "≡", sim: "∼", propto: "∝",
    to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
    Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", mapsto: "↦",
    in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", supset: "⊃",
    cup: "∪", cap: "∩", emptyset: "∅", forall: "∀", exists: "∃",
    therefore: "∴", because: "∵", degree: "°", ldots: "…", cdots: "⋯"
  };

  function renderLatexLight(rawTex) {
    let s = escapeHtml(String(rawTex || "").trim());
    // \text{...}
    s = s.replace(/\\text\{([^{}]+)\}/g, '<span class="math-text">$1</span>');
    // \frac{a}{b}
    s = s.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '<span class="math-frac"><span class="math-num">$1</span><span class="math-den">$2</span></span>');
    // \sqrt{x}
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, '<span class="math-sqrt">√<span class="math-radicand">$1</span></span>');
    // 希腊字母与运算符
    s = s.replace(/\\([A-Za-z]+)/g, (m, name) => (SYMBOLS[name] !== undefined ? SYMBOLS[name] : m));
    // 上标 ^{...} / ^x
    s = s.replace(/\^\{([^{}]+)\}/g, "<sup>$1</sup>").replace(/\^([A-Za-z0-9+\-])/g, "<sup>$1</sup>");
    // 下标 _{...} / _x
    s = s.replace(/_\{([^{}]+)\}/g, "<sub>$1</sub>").replace(/_([A-Za-z0-9+\-])/g, "<sub>$1</sub>");
    // 清理多余大括号
    s = s.replace(/[{}]/g, "");
    return s;
  }

  function renderTexToHtml(tex, displayMode) {
    if (window.katex && typeof window.katex.renderToString === "function") {
      try {
        return window.katex.renderToString(tex, {
          displayMode: Boolean(displayMode),
          throwOnError: false,
          strict: "ignore"
        });
      } catch (_) {}
    }
    return renderLatexLight(tex);
  }

  function renderAllMath(root) {
    if (!root) return;
    root.querySelectorAll(".math-inline").forEach((el) => {
      const tex = el.getAttribute("data-tex") || el.textContent || "";
      if (!tex) return;
      el.setAttribute("data-tex", tex);
      el.setAttribute("title", tex);
      el.innerHTML = renderTexToHtml(tex, false);
    });
    root.querySelectorAll(".math-block").forEach((el) => {
      const tex = el.getAttribute("data-tex") || el.querySelector(".math-tex")?.textContent || el.textContent || "";
      if (!tex) return;
      el.setAttribute("data-tex", tex);
      el.setAttribute("title", tex);
      el.innerHTML = `<span class="math-rendered">${renderTexToHtml(tex, true)}</span>`;
    });
  }

  window.YYTMath = {
    renderLatexLight,
    renderTexToHtml,
    renderAllMath
  };
})();
