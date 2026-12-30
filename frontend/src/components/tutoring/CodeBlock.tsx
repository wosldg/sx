"use client";

import { useMemo, useState } from "react";
import { Check, Copy, Play, Terminal } from "lucide-react";

interface CodeBlockProps {
  code: string;
  lang?: string;
  /** 代码练习场景：显示运行按钮（JavaScript 本地真实执行，其他语言提示） */
  showRun?: boolean;
}

// ============ 轻量语法高亮（零依赖，覆盖常用语言） ============

type TokenCls = "com" | "str" | "kw" | "num" | "fn" | "plain";

interface LangDef {
  keywords: string[];
  lineComment?: string;
  blockComment?: [string, string];
}

const KW: Record<string, string[]> = {
  python: ["def", "class", "return", "if", "elif", "else", "for", "while", "import", "from", "as", "with", "try", "except", "finally", "raise", "lambda", "yield", "async", "await", "pass", "break", "continue", "in", "not", "and", "or", "is", "None", "True", "False", "global", "nonlocal", "assert", "del", "match", "case"],
  javascript: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "new", "class", "extends", "super", "this", "import", "export", "from", "default", "try", "catch", "finally", "throw", "async", "await", "yield", "typeof", "instanceof", "in", "of", "null", "undefined", "true", "false", "void", "delete", "static", "get", "set"],
  typescript: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "new", "class", "extends", "super", "this", "import", "export", "from", "default", "try", "catch", "finally", "throw", "async", "await", "yield", "typeof", "instanceof", "in", "of", "null", "undefined", "true", "false", "void", "delete", "static", "interface", "type", "enum", "implements", "readonly", "namespace", "declare", "abstract", "as", "keyof", "never", "any", "string", "number", "boolean", "unknown"],
  java: ["public", "private", "protected", "class", "interface", "enum", "extends", "implements", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "new", "this", "super", "import", "package", "try", "catch", "finally", "throw", "throws", "static", "final", "void", "int", "long", "double", "float", "boolean", "char", "byte", "short", "true", "false", "null", "abstract", "synchronized", "volatile", "transient", "native", "instanceof"],
  c: ["int", "char", "float", "double", "void", "long", "short", "unsigned", "signed", "struct", "union", "enum", "typedef", "const", "static", "extern", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "goto", "default", "sizeof", "define", "include", "ifdef", "ifndef", "endif", "true", "false", "NULL", "bool"],
  cpp: ["int", "char", "float", "double", "void", "long", "short", "unsigned", "signed", "struct", "union", "enum", "class", "namespace", "using", "typedef", "const", "constexpr", "static", "extern", "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "goto", "default", "sizeof", "new", "delete", "true", "false", "nullptr", "public", "private", "protected", "virtual", "override", "template", "typename", "try", "catch", "throw", "bool", "auto", "inline"],
  go: ["func", "package", "import", "return", "if", "else", "for", "range", "switch", "case", "break", "continue", "go", "defer", "chan", "map", "make", "new", "type", "struct", "interface", "const", "var", "nil", "true", "false", "string", "int", "int64", "float64", "bool", "byte", "error"],
  rust: ["fn", "let", "mut", "const", "struct", "enum", "impl", "trait", "for", "while", "if", "else", "match", "return", "break", "continue", "use", "mod", "pub", "crate", "self", "super", "where", "async", "await", "move", "ref", "true", "false", "Some", "None", "Ok", "Err"],
  bash: ["if", "then", "else", "elif", "fi", "for", "while", "do", "done", "case", "esac", "function", "return", "exit", "echo", "export", "local", "read", "set", "source", "cd", "ls", "grep", "awk", "sed", "curl", "docker"],
  sql: ["SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "CREATE", "TABLE", "DATABASE", "INDEX", "VIEW", "JOIN", "LEFT", "RIGHT", "INNER", "OUTER", "FULL", "ON", "AS", "AND", "OR", "NOT", "NULL", "IS", "IN", "BETWEEN", "LIKE", "ORDER", "BY", "GROUP", "HAVING", "LIMIT", "OFFSET", "DISTINCT", "COUNT", "SUM", "AVG", "MIN", "MAX", "UNION", "ALL", "PRIMARY", "KEY", "FOREIGN", "REFERENCES", "DEFAULT", "EXISTS"],
  css: ["color", "background", "margin", "padding", "border", "display", "flex", "grid", "position", "width", "height", "font", "text", "align", "justify", "transition", "animation", "transform", "overflow", "z-index", "top", "left", "right", "bottom"],
};

const LANG_ALIAS: Record<string, string> = {
  js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript",
  py: "python", sh: "bash", shell: "bash", zsh: "bash",
  "c++": "cpp", cc: "cpp", h: "c", hpp: "cpp", cs: "c",
};

function normalizeLang(lang: string): string {
  const l = (lang || "").toLowerCase().trim();
  return LANG_ALIAS[l] ?? l;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// 代码区深色底上的 token 配色
const TOKEN_COLORS: Record<TokenCls, string> = {
  com: "#8EA2BD",
  str: "#9AD18B",
  kw: "#8FBEF5",
  num: "#E0B784",
  fn: "#F0D9A8",
  plain: "#E2EAF5",
};

/** 高亮单行（行注释/字符串/关键字/数字/函数名），返回 HTML。 */
function highlightLine(line: string, lang: string, def: LangDef): string {
  const parts: string[] = [];
  if (def.lineComment) parts.push("(?:" + def.lineComment.replace(/#/g, "\\#") + "[^\\n]*)");
  if (def.blockComment) parts.push("(?:" + def.blockComment[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\\s\\S]*?(?:" + def.blockComment[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")?)");
  parts.push('(?:"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?)');
  parts.push("(?:(?:" + def.keywords.join("|") + ")\\b)");
  parts.push("(?:\\b\\d+(?:\\.\\d+)?\\b)");
  parts.push("(?:[a-zA-Z_$][\\w$]*(?=\\s*\\())");
  const re = new RegExp(parts.map((p) => "(" + p + ")").join("|"), lang === "sql" ? "gim" : "g");

  let html = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) html += escapeHtml(line.slice(last, m.index));
    const token = m[0];
    let cls: TokenCls = "plain";
    if (token.startsWith(def.lineComment || "\u0000") || (def.blockComment && token.startsWith(def.blockComment[0]))) {
      cls = "com";
    } else if (token.startsWith('"') || token.startsWith("'")) {
      cls = "str";
    } else if (def.keywords.includes(token) || (lang === "sql" && def.keywords.includes(token.toUpperCase()))) {
      cls = "kw";
    } else if (/^\d/.test(token)) {
      cls = "num";
    } else if (/^[a-zA-Z_$][\w$]*(?=\s*\()/.test(token) && !def.keywords.includes(token)) {
      cls = "fn";
    }
    html += `<span style="color:${TOKEN_COLORS[cls]}">${escapeHtml(token)}</span>`;
    last = m.index + token.length;
    if (token.length === 0) re.lastIndex++;
  }
  html += escapeHtml(line.slice(last));
  return html;
}

function buildLangDef(lang: string): LangDef {
  const keywords = KW[lang] ?? KW.javascript ?? [];
  const def: LangDef = { keywords };
  if (["javascript", "typescript", "java", "c", "cpp", "go", "rust"].includes(lang)) {
    def.lineComment = "//";
    def.blockComment = ["/*", "*/"];
  }
  if (lang === "python") def.lineComment = "#";
  if (lang === "bash") def.lineComment = "#";
  if (lang === "rust") def.lineComment = "//";
  if (lang === "go") def.lineComment = "//";
  if (lang === "sql") def.lineComment = "--";
  if (lang === "css") def.blockComment = ["/*", "*/"];
  if (lang === "html" || lang === "xml") def.blockComment = ["<!--", "-->"];
  return def;
}

function highlightCode(code: string, lang: string): string {
  const def = buildLangDef(lang);
  return code.split("\n").map((line) => highlightLine(line, lang, def)).join("\n");
}

// ============ 组件 ============

export default function CodeBlock({ code, lang = "", showRun = false }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const [runOutput, setRunOutput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const normalized = normalizeLang(lang);
  const html = useMemo(() => {
    try {
      return highlightCode(code, normalized);
    } catch {
      return escapeHtml(code);
    }
  }, [code, normalized]);

  const lines = useMemo(() => code.replace(/\n$/, "").split("\n"), [code]);

  const copy = () => {
    navigator.clipboard?.writeText(code).then(
      () => { setCopied(true); setTimeout(() => setCopied(false), 1500); },
      () => {},
    );
  };

  /** JavaScript 本地沙箱执行：捕获 console 输出与返回值。 */
  const run = () => {
    if (running) return;
    if (normalized !== "javascript") {
      setRunOutput(`本地运行暂只支持 JavaScript，当前语言为「${lang || "未知"}」。`);
      return;
    }
    setRunning(true);
    setRunOutput(null);
    const logs: string[] = [];
    const fakeConsole = {
      log: (...args: unknown[]) => logs.push(args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ")),
      error: (...args: unknown[]) => logs.push("❌ " + args.map(String).join(" ")),
      warn: (...args: unknown[]) => logs.push("⚠️ " + args.map(String).join(" ")),
    };
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function("console", `"use strict";\n${code}`);
      const result = fn(fakeConsole);
      if (result !== undefined) logs.push("→ " + (typeof result === "object" ? JSON.stringify(result) : String(result)));
      setRunOutput(logs.length > 0 ? logs.join("\n") : "（执行完成，无输出）");
    } catch (e) {
      setRunOutput((logs.length ? logs.join("\n") + "\n" : "") + "❌ " + String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-[10px] border border-[#26324A] bg-[#172033]">
      {/* 头部：语言标签 + 复制/运行 */}
      <div className="flex items-center justify-between border-b border-[#26324A] bg-[#111A2B] px-2.5 py-1">
        <span className="text-[10px] uppercase tracking-widest text-[#93A4BD]">{lang || "code"}</span>
        <div className="flex gap-1">
          {showRun && (
            <button type="button" onClick={run} disabled={running} title="本地运行（JavaScript）" className="flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#8FBEF5] transition-colors hover:bg-[#1E2B44] disabled:opacity-50">
              <Play size={11} /> {running ? "运行中…" : "运行"}
            </button>
          )}
          <button type="button" onClick={copy} title="复制代码" className="flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#93A4BD] transition-colors hover:bg-[#1E2B44] hover:text-[#E2EAF5]">
            {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "已复制" : "复制"}
          </button>
        </div>
      </div>
      {/* 代码区：行号 + 高亮 */}
      <div className="flex overflow-x-auto py-2">
        <div className="shrink-0 select-none border-r border-[#26324A] pl-3 pr-2.5 text-right font-mono text-[11px] leading-[1.7] text-[#7C8FA9]">
          {lines.map((_, i) => <div key={i}>{i + 1}</div>)}
        </div>
        <pre
          className="m-0 px-3 font-mono text-xs leading-[1.7] whitespace-pre"
          style={{ color: TOKEN_COLORS.plain }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
      {/* 运行输出 */}
      {runOutput !== null && (
        <div className="border-t border-[#26324A] bg-[#111A2B] px-3 py-2">
          <div className="mb-1 flex items-center gap-1 text-[10px] text-[#93A4BD]"><Terminal size={11} /> 运行输出</div>
          <pre className="m-0 font-mono text-[11px] leading-[1.6] whitespace-pre-wrap text-[#E2EAF5]">{runOutput}</pre>
        </div>
      )}
    </div>
  );
}
