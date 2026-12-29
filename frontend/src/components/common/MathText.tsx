"use client";

import { useMemo } from "react";
import katex from "katex";

interface MathTextProps {
  text?: string | null;
  className?: string;
}

interface Segment {
  type: "text" | "math";
  value: string;
  display?: boolean;
}

// 匹配 $$...$$（块级）与 $...$（行内）
const MATH_RE = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;

function splitSegments(source: string): Segment[] {
  const segments: Segment[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  MATH_RE.lastIndex = 0;
  while ((match = MATH_RE.exec(source)) !== null) {
    if (match.index > last) {
      segments.push({ type: "text", value: source.slice(last, match.index) });
    }
    if (match[1] !== undefined) {
      segments.push({ type: "math", value: match[1], display: true });
    } else {
      segments.push({ type: "math", value: match[2] ?? "", display: false });
    }
    last = match.index + match[0].length;
  }
  if (last < source.length) {
    segments.push({ type: "text", value: source.slice(last) });
  }
  return segments;
}

/** 渲染含 LaTeX 公式（$...$ / $$...$$）的题干、选项、答案与解析。 */
export default function MathText({ text, className }: MathTextProps) {
  const segments = useMemo(() => splitSegments(text ?? ""), [text]);
  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === "text") {
          // 题库中部分题干把 \quad 写在 $...$ 之外（如「（\quad）」表示填空处），转为空白占位
          const plain = seg.value.replace(/\\qquad/g, "　　").replace(/\\quad/g, "　");
          return <span key={idx}>{plain}</span>;
        }
        let html = "";
        try {
          html = katex.renderToString(seg.value, {
            throwOnError: false,
            displayMode: Boolean(seg.display),
            strict: false,
          });
        } catch {
          html = seg.value;
        }
        return (
          <span
            key={idx}
            className={seg.display ? "my-1 block overflow-x-auto" : "inline-block align-middle"}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}
