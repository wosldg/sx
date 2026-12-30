"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Maximize2, RefreshCw, X } from "lucide-react";

interface MermaidDiagramProps {
  code: string;
  /** 渲染失败时是否显示重试按钮（默认显示） */
  showRetry?: boolean;
}

// ============ mindmap → graph TD 转换 ============
// mermaid 的 mindmap 渲染器在部分环境有兼容问题，前端兜底：把 mindmap 缩进语法转成 graph TD 流程图渲染。

/** 去掉 mermaid 节点形状包裹：((x)) / (x) / [x] / [[x]] / {x}，以及 id((label)) 形式 */
function stripShape(s: string): string {
  let t = s.trim();
  const m = t.match(/^[\w\u4e00-\u9fff-]+(\(\(.*\)\)|\[\[.*\]\]|\(.*\)|\[.*\]|\{.*\})$/s);
  if (m) t = m[1];
  const pairs: Array<[string, string]> = [["[[", "]]"], ["((", "))"], ["(", ")"], ["[", "]"], ["{", "}"]];
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b] of pairs) {
      if (t.startsWith(a) && t.endsWith(b) && t.length >= a.length + b.length) {
        t = t.slice(a.length, t.length - b.length).trim();
        changed = true;
      }
    }
  }
  return t || s.trim();
}

function mindmapToGraph(code: string): string {
  const lines = code.split("\n").map((l) => l.replace(/\t/g, "  ")).filter((l) => l.trim());
  if (lines.length && lines[0].trim().toLowerCase() === "mindmap") lines.shift();
  if (!lines.length) return code;
  const labels: string[] = [];
  const edges: string[] = [];
  const stack: Array<{ indent: number; id: string }> = [];
  let idc = 0;
  for (const line of lines) {
    const indent = line.length - line.trimStart().length;
    const label = stripShape(line.trim()).replace(/"/g, "'");
    const id = "n" + idc++;
    labels.push(`${id}["${label}"]`);
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    if (stack.length) edges.push(`${stack[stack.length - 1].id} --> ${id}`);
    stack.push({ indent, id });
  }
  return "graph TD\n  " + labels.join("\n  ") + "\n  " + edges.join("\n  ");
}

// ============ 渲染前消毒：LLM 生成的节点标签常含 () [] {} 等特殊字符导致解析失败 ============

/** 标签内容加双引号（已加引号的保持原样，内部双引号换成单引号） */
function quoteLabel(l: string): string {
  const s = l.trim();
  if (!s) return s;
  if (/^".*"$/.test(s) || /^'.*'$/.test(s)) return s;
  return `"${s.replace(/"/g, "'")}"`;
}

/** 单行节点形状标签补引号：单遍组合正则，按形状从长到短匹配，避免二次改写已加引号的内容 */
function quoteShapes(line: string): string {
  return line.replace(
    /\[\[([^\[\]]*?)\]\]|\(\[([^\[\]()]*?)\]\)|\(\(([^\(\)]*?)\)\)|\{\{([^\{\}]*?)\}\}|\{([^\{\}]*?)\}|\[([^\[\]]*?)\]|\(([^\(\)]*?)\)/g,
    (_m, l1, l2, l3, l4, l5, l6, l7) => {
      if (l1 !== undefined) return `[[${quoteLabel(l1)}]]`;
      if (l2 !== undefined) return `([${quoteLabel(l2)}])`;
      if (l3 !== undefined) return `((${quoteLabel(l3)}))`;
      if (l4 !== undefined) return `{{${quoteLabel(l4)}}}`;
      if (l5 !== undefined) return `{${quoteLabel(l5)}}`;
      if (l6 !== undefined) return `[${quoteLabel(l6)}]`;
      return `(${quoteLabel(l7)})`;
    },
  );
}

/** 边标签 |text| 补引号：先掩码已加引号的节点标签，避免误伤 */
function quoteEdgeLabels(line: string): string {
  const masked: string[] = [];
  const t = line.replace(/"[^"]*"/g, (m) => { masked.push(m); return `\u0000${masked.length - 1}\u0000`; });
  const r = t.replace(/\|\s*([^|]*?)\s*\|/g, (_m, x) => {
    const s = x.trim();
    if (!s || /^".*"$/.test(s)) return `|${s}|`;
    return `|${quoteLabel(s)}|`;
  });
  return r.replace(/\u0000(\d+)\u0000/g, (_m, i) => masked[Number(i)]);
}

/** 逐行给节点标签 / 边标签补双引号，兼容 [x] (x) ((x)) [[x]] ([x]) {x} 等形状 */
function sanitizeMermaid(code: string): string {
  let t = code.trim();
  // 去掉可能残留的代码围栏
  if (t.startsWith("```")) {
    const nl = t.indexOf("\n");
    if (nl >= 0) t = t.slice(nl + 1);
    if (t.endsWith("```")) t = t.slice(0, -3);
    t = t.trim();
  }
  return t
    .split("\n")
    .map((line) => quoteEdgeLabels(quoteShapes(line)))
    .join("\n");
}

/**
 * 渲染 Mermaid 代码为高清矢量 SVG。
 * 动态 import mermaid（避免首屏加载），securityLevel=strict 防注入。
 * 原始代码渲染失败时自动消毒（节点标签补引号）重试一次；仍失败则降级显示提示 + 重试 + 源码。
 */
/** 去掉 mermaid 输出 svg 上的固定宽高与 max-width 限制，改为自适应容器宽度 */
function normalizeSvg(svg: string): string {
  return svg
    .replace(/max-width:\s*[^;"]+;?/g, "")
    .replace(/style="([^"]*)"/, (_m, s: string) => `style="${s};width:100%;height:auto;"`)
    .replace(/\swidth="[^"]*"/, ' width="100%"');
}

/** 读取 svg 原始尺寸（viewBox / width-height），用于放大窗口按比例缩放 */
function readSvgSize(svg: string): { w: number; h: number } | null {
  const vb = svg.match(/viewBox="([\d.\-\s,]+)"/);
  if (vb) {
    const nums = vb[1].split(/[\s,]+/).map(Number).filter((n) => !Number.isNaN(n));
    if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) return { w: nums[2], h: nums[3] };
  }
  const w = svg.match(/\swidth="([\d.]+)"/);
  const h = svg.match(/\sheight="([\d.]+)"/);
  if (w && h) return { w: Number(w[1]), h: Number(h[1]) };
  return null;
}

export default function MermaidDiagram({ code, showRetry = true }: MermaidDiagramProps) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // 放大查看窗口
  const [expanded, setExpanded] = useState(false);
  // 原始 svg 尺寸 + 放大窗口缩放倍数（按原始尺寸等比缩放，保证文字清晰）
  const [svgSize, setSvgSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1.8);
  const idRef = useRef(`mermaid-${Math.random().toString(36).slice(2, 10)}`);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  const copySource = useCallback(() => {
    navigator.clipboard?.writeText(code).then(
      () => { setCopied(true); setTimeout(() => setCopied(false), 1500); },
      () => {},
    );
  }, [code]);

  useEffect(() => {
    let cancelled = false;
    setSvg(null);
    setError(false);

    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          theme: "base",
          themeVariables: {
            primaryColor: "#e8f5f1",
            primaryTextColor: "#1a3a32",
            primaryBorderColor: "#5a9e8e",
            lineColor: "#5a9e8e",
            fontFamily: "inherit",
          },
        });
        // mindmap 语法渲染器有兼容问题，转成 graph TD 渲染
        const finalCode = code.trimStart().startsWith("mindmap") ? mindmapToGraph(code) : code;
        const renderOnce = async (id: string, src: string) => {
          const { svg } = await Promise.race([
            mermaid.render(id, src),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Mermaid render timeout")), 10000)),
          ]);
          return svg;
        };
        let rendered: string;
        try {
          rendered = await renderOnce(idRef.current + (attempt > 0 ? `-r${attempt}` : ""), finalCode);
        } catch (firstErr) {
          // 原始代码解析失败：消毒（节点标签补引号）后重试一次
          console.warn("Mermaid raw render failed, retrying with sanitized code:", firstErr);
          rendered = await renderOnce(idRef.current + `-s${attempt}`, sanitizeMermaid(finalCode));
        }
        if (!cancelled) {
          setSvgSize(readSvgSize(rendered));
          setSvg(normalizeSvg(rendered));
        }
      } catch (e) {
        console.error("Mermaid render failed:", e);
        if (!cancelled) setError(true);
      }
    })();

    return () => { cancelled = true; };
  }, [code, attempt]);

  // 渲染失败：降级提示 + 重试 + 源码查看（禁止裸代码直出）
  if (error) {
    return (
      <div className="my-2 rounded-[10px] border border-[#f5e6b8] bg-[#fffaf0] p-2.5">
        <div className="flex items-center gap-1.5 text-xs text-[#9a7b2e]">
          <AlertTriangle size={13} /> 示意图渲染失败，请重试或查看源码
        </div>
        <div className="mt-2 flex items-center gap-2">
          {showRetry && (
            <button onClick={() => setAttempt((a) => a + 1)} className="flex cursor-pointer items-center gap-1 rounded-md border-none bg-[#5a9e8e] px-2.5 py-1 text-[11px] font-medium text-white">
              <RefreshCw size={11} /> 重试渲染
            </button>
          )}
          <button onClick={copySource} className="flex cursor-pointer items-center gap-1 rounded-md border border-[#e0ebe6] bg-white px-2.5 py-1 text-[11px] text-[#7A9A92]">
            {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "已复制" : "复制源码"}
          </button>
          <button onClick={() => setShowSource((v) => !v)} className="cursor-pointer rounded-md border border-[#e0ebe6] bg-white px-2.5 py-1 text-[11px] text-[#7A9A92]">
            {showSource ? "收起源码" : "查看源码"}
          </button>
        </div>
        {showSource && (
          <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-white p-2.5 text-[11px] leading-[1.7] text-[#3A6B5E]">{code}</pre>
        )}
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="my-2 flex h-40 items-center justify-center rounded-[10px] bg-[#f7faf9]">
        <span className="text-xs text-[#7A9A92]">示意图渲染中…</span>
      </div>
    );
  }

  return (
    <>
      <div className="my-2 overflow-hidden rounded-[10px] border border-[#eef2ef] bg-white">
        {/* 头部：放大 / 复制源码 / 查看源码 */}
        <div className="flex flex-wrap items-center justify-between gap-y-1 border-b border-[#f0f4ef] bg-[#fafcfa] px-3 py-1">
          <span className="text-[10px] font-medium uppercase tracking-widest text-[#9db8b0]">Mermaid 示意图</span>
          <div className="flex flex-wrap items-center gap-1">
            <button onClick={() => setExpanded(true)} title="放大查看示意图" className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[#5a9e8e40] bg-white px-1.5 py-0.5 text-[10px] text-[#5a7a72] hover:bg-[#f0faf8] hover:text-[#3A6B5E]">
              <Maximize2 size={10} /> 放大
            </button>
            <button onClick={copySource} title="复制 Mermaid 源码" className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[#9db8b0]">
              {copied ? <Check size={10} /> : <Copy size={10} />} {copied ? "已复制" : "复制源码"}
            </button>
            <button onClick={() => setShowSource((v) => !v)} className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] text-[#9db8b0]">
              {showSource ? "收起源码" : "查看源码"}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto p-4 [&_svg]:min-h-[260px]" dangerouslySetInnerHTML={{ __html: svg }} />
        {showSource && (
          <pre className="m-0 max-h-48 overflow-auto border-t border-[#f0f4ef] bg-[#fafcfa] p-3 text-[11px] leading-[1.7] text-[#3A6B5E]">{code}</pre>
        )}
      </div>

      {/* 放大查看窗口：图谱填满窗口宽度，可滚动，Esc / 点遮罩关闭 */}
      {expanded && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setExpanded(false)}>
          <div className="flex h-[94vh] w-[96vw] max-w-[1800px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#f0f4ef] px-4 py-2">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-[#25584B]">
                <Maximize2 size={15} className="text-[#5a9e8e]" /> 示意图 · 放大查看
              </span>
              <div className="flex items-center gap-2">
                {/* 缩放控制：按原始尺寸等比缩放，超出窗口可滚动 */}
                <div className="flex items-center gap-1 rounded-lg border border-[#e0ebe6] bg-white px-1 py-0.5">
                  <button onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))} title="缩小" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[13px] leading-none text-[#5a7a72] hover:bg-[#f0faf8]">−</button>
                  <span className="min-w-[38px] text-center text-[11px] tabular-nums text-[#5a7a72]">{Math.round(zoom * 100)}%</span>
                  <button onClick={() => setZoom((z) => Math.min(5, +(z + 0.2).toFixed(1)))} title="放大" className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[13px] leading-none text-[#5a7a72] hover:bg-[#f0faf8]">+</button>
                  <button onClick={() => setZoom(1.8)} title="恢复默认" className="cursor-pointer rounded px-1.5 text-[10px] text-[#9db8b0] hover:bg-[#f0faf8] hover:text-[#5a7a72]">重置</button>
                </div>
                <button onClick={copySource} className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#7A9A92] hover:text-[#25584B]">
                  {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? "已复制" : "复制源码"}
                </button>
                <button onClick={() => setExpanded(false)} title="关闭（Esc）" className="rounded-md p-1 text-[#7A9A92] hover:bg-[#f0faf8] hover:text-[#25584B]">
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#fafcfa] p-6">
              {/* 按原始宽高 × 缩放倍数设定画布尺寸，svg 填满该画布，文字随之等比放大 */}
              <div
                className="[&_svg]:!h-auto [&_svg]:!w-full"
                style={{
                  width: Math.round((svgSize?.w ?? 900) * zoom),
                  minWidth: "100%",
                }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
