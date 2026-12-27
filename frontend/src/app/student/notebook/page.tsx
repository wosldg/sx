"use client";

import { useCallback, useEffect, useState } from "react";

import * as correctionApi from "@/lib/api/correction";
import type { NotebookItem } from "@/lib/api/correction";

export default function StudentNotebookPage() {
  const [items, setItems] = useState<NotebookItem[]>([]);
  const [pointCode, setPointCode] = useState("");
  const [errorType, setErrorType] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await correctionApi.listNotebook({
        point_code: pointCode || undefined,
        error_type: errorType || undefined,
        limit: 100,
      });
      setItems(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载错题本失败");
    } finally {
      setLoading(false);
    }
  }, [pointCode, errorType]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">错题本</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">自动收录错题与诊断结果，支持按考点、错误类型筛选。</p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-3 rounded-2xl border border-[#e6ede8] bg-white p-4 shadow-sm">
        <input
          className="rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
          placeholder="按考点编码筛选"
          value={pointCode}
          onChange={(e) => setPointCode(e.target.value)}
        />
        <input
          className="rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
          placeholder="按错误类型筛选，如 计算失误"
          value={errorType}
          onChange={(e) => setErrorType(e.target.value)}
        />
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-xl bg-[#5a9e8e] px-4 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e]"
        >
          筛选
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-[#7A9A92]">加载中…</p>
      ) : items.length === 0 ? (
        <p className="rounded-2xl border border-[#e6ede8] bg-white p-6 text-sm text-[#7A9A92] shadow-sm">
          错题本为空。去「错题辅导」上传一道错题试试。
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const errors = (item.diagnosis?.errors as Array<Record<string, unknown>> | undefined) ?? [];
            return (
              <li key={item.id} className="rounded-2xl border border-[#e6ede8] bg-white p-5 shadow-sm">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#7A9A92]">
                  <span className="rounded-full bg-[#FDE8E0] px-2 py-0.5 text-[#C0563E]">
                    {item.error_type ?? "待确认"}
                  </span>
                  {item.point_code && (
                    <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{item.point_code}</span>
                  )}
                  <span>{new Date(item.created_at).toLocaleString()}</span>
                </div>
                {item.question_text && (
                  <p className="text-sm text-[#25584B]">题目：{item.question_text}</p>
                )}
                {errors.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm text-[#3A6B5E]">
                    {errors.map((err, idx) => (
                      <li key={idx}>
                        {String(err.error_type ?? "")}：{String(err.reason ?? "")}
                      </li>
                    ))}
                  </ul>
                )}
                {item.tutoring_summary && (
                  <p className="mt-2 text-xs text-[#7A9A92]">辅导总结：{item.tutoring_summary}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
