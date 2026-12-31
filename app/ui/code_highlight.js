/**
 * 轻量离线代码块语法高亮模块（window.YYTCodeHighlight）
 * 零外部依赖、单遍安全分词（无 XSS / 无重复替换污染），
 * 仅添加 <span class="hl-*"> 包裹，不改变 code.textContent，导出 Markdown 完全无损。
 * 依赖：window.YYTUtils
 */
(function () {
  "use strict";

  const { escapeHtml } = window.YYTUtils;

  const KEYWORDS = {
    js: /\b(?:const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|this|true|false|null|undefined|void|yield)\b/,
    py: /\b(?:def|class|return|if|elif|else|for|while|break|continue|import|from|as|pass|try|except|finally|raise|with|lambda|yield|async|await|and|or|not|in|is|True|False|None|global|nonlocal|self)\b/,
    rust: /\b(?:fn|let|mut|const|struct|enum|impl|trait|pub|use|mod|match|if|else|for|while|loop|return|break|continue|async|await|where|ref|move|true|false|Some|None|Ok|Err|Self|self)\b/,
    go: /\b(?:func|var|const|type|struct|interface|package|import|return|if|else|for|range|switch|case|default|break|continue|go|defer|chan|select|map|true|false|nil)\b/,
    sql: /\b(?:SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|ALTER|JOIN|LEFT|RIGHT|INNER|ON|GROUP|BY|ORDER|ASC|DESC|LIMIT|OFFSET|AND|OR|NOT|NULL|AS|DISTINCT|COUNT|SUM|AVG|MAX|MIN|INDEX|PRIMARY|KEY|EXISTS|HAVING|UNION)\b/i,
    sh: /\b(?:if|then|else|elif|fi|for|in|do|done|while|case|esac|function|return|export|local|echo|cd|ls|mkdir|rm|cp|mv|cat|grep|awk|sed|python|node|git|npm)\b/,
    c: /\b(?:int|long|short|char|float|double|void|unsigned|signed|struct|enum|union|typedef|const|static|extern|return|if|else|for|while|do|switch|case|break|continue|sizeof|include|define|true|false|NULL|nullptr|class|public|private|protected|template|typename|auto|namespace|std)\b/,
    css: /\b(?:color|background|border|margin|padding|display|flex|grid|position|top|left|right|bottom|width|height|font|text|line-height|align-items|justify-content|gap|radius|opacity|z-index|overflow|transition|transform|box-shadow|cursor|none|auto|block|inline|important)\b/i
  };

  function normalizeLang(lang) {
    const l = (lang || "").trim().toLowerCase();
    if (!l || l === "text" || l === "plain" || l === "txt") return "";
    if (["js", "javascript", "ts", "typescript", "jsx", "tsx", "mjs", "cjs"].includes(l)) return "js";
    if (["py", "python"].includes(l)) return "py";
    if (["rs", "rust"].includes(l)) return "rust";
    if (["go", "golang"].includes(l)) return "go";
    if (["sql", "sqlite", "postgres", "mysql"].includes(l)) return "sql";
    if (["sh", "bash", "zsh", "shell", "ps1", "powershell", "bat", "cmd"].includes(l)) return "sh";
    if (["c", "cpp", "cc", "cxx", "h", "hpp", "java", "cs", "csharp"].includes(l)) return "c";
    if (["css", "scss", "less"].includes(l)) return "css";
    if (["json", "jsonc"].includes(l)) return "json";
    if (["html", "htm", "xml", "svg"].includes(l)) return "html";
    if (["yaml", "yml", "toml", "ini"].includes(l)) return "yaml";
    return "";
  }

  function highlightCode(text, lang) {
    const norm = normalizeLang(lang);
    if (!norm) return escapeHtml(text);

    if (norm === "html") {
      return escapeHtml(text).replace(
        /(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[a-zA-Z0-9:-]+)|(\s[a-zA-Z0-9:-]+=)(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;)/g,
        (m, com, tag, attr, val) => {
          if (com) return `<span class="hl-com">${com}</span>`;
          if (tag) return `<span class="hl-kw">${tag}</span>`;
          return `<span class="hl-fn">${attr}</span><span class="hl-str">${val}</span>`;
        }
      );
    }

    const parts = [];
    if (norm === "py" || norm === "sh" || norm === "yaml") {
      parts.push("(#[^\\n]*)");
    } else if (norm === "sql") {
      parts.push("(--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)");
    } else {
      parts.push("(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)");
    }
    parts.push("(\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|`(?:\\\\.|[^`\\\\])*`)");
    parts.push("(\\b\\d+(?:\\.\\d+)?\\b)");

    const kw = KEYWORDS[norm];
    if (kw) parts.push(`(${kw.source})`);

    const master = new RegExp(parts.join("|"), norm === "sql" ? "gi" : "g");
    let out = "";
    let last = 0;
    let m;
    while ((m = master.exec(text)) !== null) {
      if (m.index > last) out += escapeHtml(text.slice(last, m.index));
      const tok = escapeHtml(m[0]);
      if (m[1]) out += `<span class="hl-com">${tok}</span>`;
      else if (m[2]) out += `<span class="hl-str">${tok}</span>`;
      else if (m[3]) out += `<span class="hl-num">${tok}</span>`;
      else if (m[4]) out += `<span class="hl-kw">${tok}</span>`;
      else out += tok;
      last = m.index + m[0].length;
    }
    if (last < text.length) out += escapeHtml(text.slice(last));
    return out;
  }

  function highlightPre(pre) {
    if (!pre) return;
    const code = pre.querySelector("code");
    if (!code) return;
    const rawLang = pre.dataset.lang || (code.className.match(/language-([a-z0-9_+#.-]+)/i)?.[1] || "");
    const lang = normalizeLang(rawLang);
    if (!lang) return;
    // 若用户正在代码块内编辑，避免打断光标
    const sel = window.getSelection();
    if (sel && sel.rangeCount && pre.contains(sel.anchorNode)) return;
    const rawText = code.textContent || "";
    code.innerHTML = highlightCode(rawText, lang);
    pre.dataset.highlighted = "1";
  }

  function highlightAllInEditor(editor) {
    if (!editor) return;
    editor.querySelectorAll("pre").forEach((pre) => highlightPre(pre));
  }

  window.YYTCodeHighlight = {
    normalizeLang,
    highlightCode,
    highlightPre,
    highlightAllInEditor
  };
})();
