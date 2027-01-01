"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Maximize2, Network, X } from "lucide-react";
import katex from "katex";
import "katex/dist/katex.min.css";

export type GraphMastery = "mastered" | "learning" | "unlearned" | "current";

interface GraphTopicNode {
  name: string;
  difficulty?: number;
  /** 知识点核心说明（悬浮预览展示） */
  description?: string;
}

interface KnowledgeGraphCardProps {
  /** 当前知识点（路径终点，高亮显示） */
  primary: string;
  /** 当前知识点核心说明（悬浮预览展示） */
  primaryDescription?: string;
  /** 前置知识链（按学习顺序） */
  prerequisites: GraphTopicNode[];
  /** 关联知识点 */
  related: GraphTopicNode[];
  /** 掌握状态映射（mastered/learning/unlearned） */
  mastery: Record<string, GraphMastery>;
  /** 点击节点 → 自动发起该知识点讲解 */
  onExplain: (name: string) => void;
}

// ============ 布局计算 ============

/** 估算文本渲染宽度（CJK 全角按字号，ASCII 按 0.62 倍） */
function estTextWidth(text: string, fontPx: number): number {
  let w = 0;
  for (const ch of text) {
    w += /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch) ? fontPx : fontPx * 0.62;
  }
  return w;
}

interface LaidNode {
  name: string;
  status: GraphMastery;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  description?: string;
  difficulty?: number;
}

// 掌握状态配色：绿=已掌握 / 蓝=学习中 / 灰=未学 / 深绿=当前
const STATUS_STYLE: Record<GraphMastery, { fill: string; stroke: string; text: string }> = {
  mastered: { fill: "#E4F5EC", stroke: "#8FCFAA", text: "#2E7D5B" },
  learning: { fill: "#EAF1FB", stroke: "#A9C8E8", text: "#335FA3" },
  unlearned: { fill: "#F7FAFE", stroke: "#D7E5F7", text: "#6B7E96" },
  current: { fill: "#3E72BE", stroke: "#335FA3", text: "#ffffff" },
};

const LEGEND: Array<{ status: GraphMastery; label: string }> = [
  { status: "mastered", label: "已掌握" },
  { status: "learning", label: "学习中" },
  { status: "unlearned", label: "未学" },
  { status: "current", label: "当前" },
];

/** 名称过长时截断，完整名称放 title 提示 */
function truncate(name: string, maxChars: number): string {
  return name.length > maxChars ? name.slice(0, maxChars - 1) + "…" : name;
}

// ============ 节点标签内的数学符号格式化 ============
// SVG <text> 无法使用 KaTeX，节点名里常带 LaTeX（如 \frac{x^2}{a^2}、x^2），
// 这里把常见 LaTeX 语法转成 Unicode 数学符号，避免显示成 "x^2/a^2" 这类"乱码"。

const SUP: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ",
  a: "ᵃ", b: "ᵇ", c: "ᶜ", d: "ᵈ", e: "ᵉ", f: "ᶠ", g: "ᵍ", h: "ʰ", j: "ʲ", k: "ᵏ", l: "ˡ",
  m: "ᵐ", o: "ᵒ", p: "ᵖ", r: "ʳ", s: "ˢ", t: "ᵗ", u: "ᵘ", v: "ᵛ", w: "ʷ", x: "ˣ", y: "ʸ", z: "ᶻ",
};

const SUB: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", n: "ₙ",
};

// LaTeX 命令 → Unicode 符号（单遍替换，避免 \in 吃掉 \infty、\int 这类前缀冲突）
const LATEX_SYMBOLS: Record<string, string> = {
  left: "", right: "", quad: " ", qquad: " ",
  pm: "±", mp: "∓", times: "×", div: "÷", cdot: "·", ast: "∗",
  in: "∈", notin: "∉", leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠",
  approx: "≈", equiv: "≡", infty: "∞", cup: "∪", cap: "∩", subset: "⊂", subseteq: "⊆",
  emptyset: "∅", varnothing: "∅", angle: "∠", triangle: "△", perp: "⊥", parallel: "∥",
  sim: "∽", because: "∵", therefore: "∴", sum: "∑", prod: "∏", int: "∫",
  to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftrightarrow: "⇔", leftrightarrow: "↔",
  pi: "π", alpha: "α", beta: "β", gamma: "γ", delta: "δ", theta: "θ", lambda: "λ",
  mu: "μ", nu: "ν", rho: "ρ", sigma: "σ", tau: "τ", omega: "ω", varphi: "φ", phi: "φ",
  Delta: "Δ", Omega: "Ω", Sigma: "Σ", Lambda: "Λ",
  sin: "sin", cos: "cos", tan: "tan", cot: "cot", log: "log", ln: "ln", lg: "lg", exp: "exp",
  circ: "°", degree: "°",
};

/** 把 ^x / ^{...} 转成上标 Unicode */
function toSup(s: string): string {
  const out = Array.from(s).map((ch) => SUP[ch] ?? ch);
  return out.join("");
}

/** 把 _x / _{...} 转成下标 Unicode（无对应字符则保留原样） */
function toSub(s: string): string {
  const out = Array.from(s).map((ch) => SUB[ch] ?? ch);
  return out.join("");
}

/** 节点标签格式化：LaTeX 片段 → Unicode 数学符号，去掉 $ 与多余括号 */
export function formatMathLabel(text: string): string {
  let t = String(text || "");
  // 去掉数学分隔符
  t = t.replace(/\\\$|\$\$|\$/g, "").replace(/\\\(|\\\)|\\\[|\\\]/g, "");
  // \frac{A}{B} → A/B（支持一层嵌套花括号内容）
  // 用哨兵字符包裹，避免展开后的字母与前一个命令粘连（如 \pm\frac{b}{a} 变成 pmb/a）
  const M = "\u0001";
  t = t.replace(/\\[dt]frac/g, "\\frac");
  for (let i = 0; i < 3; i++) {
    t = t.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_m, a: string, b: string) => `${M}${a}/${b}${M}`);
  }
  t = t.replace(/\\sqrt\{([^{}]*)\}/g, `√($1)`).replace(/\\sqrt/g, "√");
  // 命令单遍替换（未知命令去掉反斜杠保留名称）
  t = t.replace(/\\([a-zA-Z]+)/g, (_m, name: string) => LATEX_SYMBOLS[name] ?? name);
  // 上标 / 下标
  t = t.replace(/\^\{([^{}]*)\}/g, (_m, x: string) => toSup(x)).replace(/\^(\S)/g, (_m, x: string) => toSup(x));
  t = t.replace(/_\{([^{}]*)\}/g, (_m, x: string) => toSub(x)).replace(/_(\S)/g, (_m, x: string) => toSub(x));
  // 清理哨兵、残留花括号（含 \{ \} 转义）与多余空白
  t = t.split(M).join("").replace(/\\[{}]/g, "").replace(/[{}]/g, "");
  return t.replace(/\s{2,}/g, " ").trim();
}

/** 行内 LaTeX 渲染：$...$ → KaTeX，失败降级原文 */
function renderMathText(text: string, keyPrefix: string): ReactNode[] {
  const out: React.ReactNode[] = [];
  const src = text.replace(/\\\$/g, "$");
  const regex = /\$([^$\n]+?)\$/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(src)) !== null) {
    if (m.index > last) out.push(<span key={`${keyPrefix}-t${idx}`}>{src.slice(last, m.index)}</span>);
    let html: string;
    try {
      html = katex.renderToString(m[1].trim(), { throwOnError: false, strict: false });
    } catch {
      html = m[1];
    }
    out.push(<span key={`${keyPrefix}-i${idx}`} dangerouslySetInnerHTML={{ __html: html }} />);
    last = m.index + m[0].length;
    idx += 1;
  }
  if (last < src.length) out.push(<span key={`${keyPrefix}-t${idx}`}>{src.slice(last)}</span>);
  // 没有 $...$ 包裹但含 LaTeX 命令时，按 Unicode 数学符号兜底渲染
  if (idx === 0) return [<span key={`${keyPrefix}-plain`}>{formatMathLabel(src)}</span>];
  return out;
}

// ============ 组件 ============

export default function KnowledgeGraphCard({ primary, primaryDescription, prerequisites, related, mastery, onExplain }: KnowledgeGraphCardProps) {
  // 悬浮预览：当前悬停节点（null = 无预览）
  const [hoverNode, setHoverNode] = useState<LaidNode | null>(null);
  // 放大查看窗口
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  const statusLabelOf = (s: GraphMastery) =>
    s === "current" ? "当前知识点" : s === "mastered" ? "已掌握" : s === "learning" ? "学习中" : "未学";

  /** 图谱主体（SVG + 悬浮预览），scale > 1 时整体等比放大 */
  const renderGraph = (scale: number) => (
    <div style={{ width: width * scale, height: height * scale }}>
      <div style={{ position: "relative", width, height, transform: `scale(${scale})`, transformOrigin: "top left" }}>
        <svg width={width} height={height} style={{ display: "block" }}>
          <defs>
            <marker id="kg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 8 4 L 0 8 z" fill="#3E72BE" />
            </marker>
          </defs>
          {links.map((l, i) => (
            <path key={i} d={l.path} fill="none" stroke={l.dashed ? "#6B7E96" : "#3E72BE"} strokeWidth={1.5}
              strokeDasharray={l.dashed ? "4 3" : undefined} markerEnd={l.dashed ? undefined : "url(#kg-arrow)"} opacity={0.75} />
          ))}
          {nodes.map((n) => {
            const st = STATUS_STYLE[n.status];
            return (
              <g
                key={n.name}
                role="button"
                tabIndex={0}
                aria-label={`${n.name}（${statusLabelOf(n.status)}），点击讲解该知识点`}
                onClick={() => onExplain(n.name)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onExplain(n.name); } }}
                onMouseEnter={() => setHoverNode(n)}
                onMouseLeave={() => setHoverNode(null)}
                onFocus={() => setHoverNode(n)}
                onBlur={() => setHoverNode(null)}
                className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-[#2B527F]"
              >
                <title>{n.name}（{statusLabelOf(n.status)}）</title>
                <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={n.status === "current" ? 10 : 8}
                  fill={st.fill} stroke={st.stroke} strokeWidth={n.status === "current" ? 2 : 1}
                  style={{ filter: n.status === "current" ? "drop-shadow(0 2px 6px rgba(62,114,190,0.35))" : undefined }} />
                {/* 标签用 foreignObject + HTML 渲染，支持换行与 Unicode 数学符号（x²、a²、√ 等） */}
                <foreignObject x={n.x} y={n.y} width={n.w} height={n.h} style={{ pointerEvents: "none" }}>
                  <div
                    style={{
                      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
                      padding: "0 5px", boxSizing: "border-box", textAlign: "center", lineHeight: 1.25, overflow: "hidden",
                      fontSize: n.status === "current" ? 13 : 12, fontWeight: n.status === "current" ? 700 : 500,
                      color: st.text, wordBreak: "break-word",
                    }}
                  >
                    {formatMathLabel(n.name)}
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </svg>
        {/* 悬浮预览卡片：显示知识点核心说明（上排节点向下弹，下排节点向上弹，避免被容器裁剪） */}
        {hoverNode && (
          <div style={{
            position: "absolute", left: hoverNode.cx, top: hoverNode.y < 60 ? hoverNode.y + hoverNode.h + 8 : hoverNode.y - 8,
            transform: hoverNode.y < 60 ? "translateX(-50%)" : "translate(-50%, -100%)",
            width: 230, background: "#fff", border: "1px solid #3E72BE40", borderRadius: 10,
            boxShadow: "0 4px 16px rgba(43,82,127,0.16)", padding: "8px 10px", zIndex: 20, pointerEvents: "none",
          }}>
            <div className="mb-1 flex items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_STYLE[hoverNode.status].fill, border: `1px solid ${STATUS_STYLE[hoverNode.status].stroke}` }} />
              <span className="text-xs font-bold text-[#2B527F]">{formatMathLabel(hoverNode.name)}</span>
              <span className="text-xs text-[#6B7E96]">{statusLabelOf(hoverNode.status)}</span>
            </div>
            {hoverNode.description
              ? <div className="text-xs leading-[1.6] text-[#5B7496]">{renderMathText(hoverNode.description, "kgd")}</div>
              : <div className="text-xs leading-[1.6] text-[#6B7E96]">点击节点可发起该知识点讲解</div>}
            {typeof hoverNode.difficulty === "number" && (
              <div className="mt-1 flex items-center gap-1 text-xs text-[#5B7496]">
                <span>难度</span>
                <span className="flex items-center gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((lv) => (
                    <span
                      key={lv}
                      className={`h-1.5 w-2.5 rounded-full ${lv <= Math.min(5, Math.max(1, hoverNode.difficulty ?? 1)) ? "bg-[#3E72BE]" : "bg-[#DCE7F5]"}`}
                    />
                  ))}
                </span>
                <span className="tabular-nums">{Math.min(5, Math.max(1, hoverNode.difficulty))} / 5</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
  const { nodes, width, height, links } = useMemo(() => {
    const pad = 14;
    const gap = 40; // 行内节点间距（容纳箭头）
    const relGap = 18;
    /** 宽度夹取：节点最小/最大宽度之间，超长标签换行显示 */
    const clampW = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

    const statusOf = (name: string, fallback: GraphMastery): GraphMastery => mastery[name] ?? fallback;

    // 第一行：前置链 → 当前知识点
    const row1: LaidNode[] = [];
    let x = pad;
    const row1Y = 18;
    for (const p of prerequisites) {
      const display = truncate(p.name, 22);
      const w = clampW(estTextWidth(display, 12) + 26, 64, 230);
      const h = 46;
      row1.push({ name: p.name, status: statusOf(p.name, "unlearned"), x, y: row1Y, w, h, cx: x + w / 2, cy: row1Y + h / 2, description: p.description, difficulty: p.difficulty });
      x += w + gap;
    }
    // 当前知识点（终点，放大高亮）
    const primaryDisplay = truncate(primary, 22);
    const pw = clampW(estTextWidth(primaryDisplay, 13) + 32, 84, 250);
    const ph = 50;
    const primaryNode: LaidNode = {
      name: primary,
      status: "current",
      x,
      y: row1Y - 4,
      w: pw,
      h: ph,
      cx: x + pw / 2,
      cy: row1Y - 4 + ph / 2,
      description: primaryDescription,
    };
    row1.push(primaryNode);
    const row1Width = x + pw - pad + pad;

    // 第二行：关联知识点（整体居中排布在当前知识点下方）
    const row2: LaidNode[] = [];
    let row2Total = 0;
    for (const r of related) {
      row2Total += clampW(estTextWidth(truncate(r.name, 18), 11) + 22, 60, 190);
    }
    row2Total += related.length > 0 ? relGap * (related.length - 1) : 0;
    let rx = Math.max(pad, primaryNode.cx - row2Total / 2);
    const row2Y = 140;
    for (const r of related) {
      const display = truncate(r.name, 18);
      const w = clampW(estTextWidth(display, 11) + 22, 60, 190);
      const h = 40;
      row2.push({ name: r.name, status: statusOf(r.name, "unlearned"), x: rx, y: row2Y, w, h, cx: rx + w / 2, cy: row2Y + h / 2, description: r.description, difficulty: r.difficulty });
      rx += w + relGap;
    }
    const row2Width = related.length > 0 ? rx - relGap - pad + pad : 0;

    // 连线：前置链实线箭头 + 关联知识点树状虚线（干线→母线→支路，无交叉）
    const links: Array<{ from: LaidNode; to: LaidNode; dashed: boolean; path: string }> = [];
    for (let i = 0; i < row1.length - 1; i++) {
      const a = row1[i];
      const b = row1[i + 1];
      links.push({ from: a, to: b, dashed: false, path: `M ${a.x + a.w} ${a.cy} L ${b.x - 4} ${b.cy}` });
    }
    if (row2.length > 0) {
      const busY = row2Y - 24;
      const first = row2[0];
      const last = row2[row2.length - 1];
      // 干线：当前知识点底部垂直向下
      links.push({ from: primaryNode, to: primaryNode, dashed: true, path: `M ${primaryNode.cx} ${primaryNode.y + primaryNode.h} L ${primaryNode.cx} ${busY}` });
      // 母线：水平横贯（覆盖干线落点与全部关联节点）
      links.push({ from: first, to: last, dashed: true, path: `M ${Math.min(primaryNode.cx, first.cx)} ${busY} L ${Math.max(primaryNode.cx, last.cx)} ${busY}` });
      // 支路：母线垂直向下到各关联节点顶部
      for (const r of row2) {
        links.push({ from: r, to: r, dashed: true, path: `M ${r.cx} ${busY} L ${r.cx} ${r.y - 3}` });
      }
    }

    return {
      nodes: [...row1, ...row2],
      width: Math.max(row1Width, row2Width, 240),
      height: related.length > 0 ? row2Y + 40 + pad : row1Y + ph + pad,
      links,
    };
  }, [primary, prerequisites, related, mastery]);

  const card = (
    <div className="my-2 overflow-hidden rounded-xl border border-[#DCE7F5] bg-[#F7FAFE]">
      {/* 头部（窄气泡时自动换行，保证「放大」按钮不被裁剪） */}
      <div className="flex flex-wrap items-center justify-between gap-y-1 px-3 pb-1 pt-2">
        <div className="flex items-center gap-1 text-xs text-[#5B7496]">
          <Network size={13} className="text-[#335FA3]" /> 知识路径图
          <span className="text-xs text-[#6B7E96]">点击节点可讲解该知识点</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {LEGEND.map((l) => (
            <span key={l.status} className="flex items-center gap-1 text-xs text-[#5B7496]">
              <span className="h-2 w-2 rounded-full" style={{ background: STATUS_STYLE[l.status].fill, border: `1px solid ${STATUS_STYLE[l.status].stroke}` }} />
              {l.label}
            </span>
          ))}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            title="放大查看知识图谱"
            className="ml-0.5 flex shrink-0 items-center gap-1 rounded-md border border-[#3E72BE40] bg-white px-1.5 py-0.5 text-xs text-[#5B7496] transition-colors hover:bg-[#F7FAFE] hover:text-[#335FA3]"
          >
            <Maximize2 size={11} /> 放大
          </button>
        </div>
      </div>
      {/* SVG 图谱：前置链实线箭头 + 关联虚线曲线 + 掌握状态配色节点 + 悬浮预览卡片（默认 1.35 倍放大显示） */}
      <div className="relative overflow-x-auto px-2 pb-2 pt-1">
        {renderGraph(1.35)}
      </div>
    </div>
  );

  // 放大查看窗口：整体等比放大 1.6 倍，可滚动查看，支持 Esc / 点击遮罩关闭
  const overlay = expanded ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) setExpanded(false); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`知识路径图：${primary}`}
        className="flex h-[94vh] w-[96vw] max-w-[1800px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#3E72BE26] px-4 py-3">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[#2B527F]">
            <Network size={15} className="text-[#335FA3]" /> 知识路径图 · {primary}
          </div>
          <div className="flex items-center gap-3">
            <div className="flex gap-3">
              {LEGEND.map((l) => (
                <span key={l.status} className="flex items-center gap-1 text-xs text-[#5B7496]">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_STYLE[l.status].fill, border: `1px solid ${STATUS_STYLE[l.status].stroke}` }} />
                  {l.label}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="关闭知识图谱"
              title="关闭（Esc）"
              className="rounded-md p-1 text-[#5B7496] transition-colors hover:bg-[#EAF1FB] hover:text-[#2B527F]"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-white p-6">
          {renderGraph(1.8)}
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      {card}
      {overlay}
    </>
  );
}
