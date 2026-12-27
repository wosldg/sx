"use client";

import { useCallback, useEffect, useState } from "react";

import * as ragApi from "@/lib/api/rag";
import type { RagHit } from "@/lib/api/rag";

export default function KnowledgeSearchPage() {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<RagHit[]>([]);
  const [mode, setMode] = useState("keyword");
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await ragApi.listKnowledge({ limit: 20 });
      setHits(res.items);
      setTotal(res.total);
      setMode("list");
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载知识库失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) {
      await loadAll();
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await ragApi.retrieveKnowledge(query.trim(), 10);
      setHits(res.hits);
      setTotal(res.hits.length);
      setMode(res.mode);
    } catch (e) {
      setError(e instanceof Error ? e.message : "检索失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">数学知识库检索</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          按知识点名称 / 考点编码检索概念定义、课标要求与典型解法（粗版关键词检索，后续接入向量语义检索）。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}

      <form onSubmit={handleSearch} className="flex flex-wrap gap-3 rounded-2xl border border-[#e6ede8] bg-white p-4 shadow-sm">
        <input
          className="min-w-[240px] flex-1 rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
          placeholder="输入知识点关键词，如 函数单调性、立体几何"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
        >
          {loading ? "检索中…" : "检索"}
        </button>
        <button
          type="button"
          onClick={() => {
            setQuery("");
            void loadAll();
          }}
          className="rounded-xl border border-[#d9e5e0] px-4 py-2 text-sm text-[#3A6B5E] hover:bg-[#f5f7f3]"
        >
          重置
        </button>
      </form>

      <p className="text-xs text-[#7A9A92]">
        共 {total} 条结果 · 检索模式：{mode === "list" ? "浏览全部" : mode}
      </p>

      {loading ? (
        <p className="text-sm text-[#7A9A92]">加载中…</p>
      ) : hits.length === 0 ? (
        <p className="rounded-2xl border border-[#e6ede8] bg-white p-6 text-sm text-[#7A9A92] shadow-sm">
          未找到匹配的考点。请先在数据库导入 newdata 考点数据（见 backend/scripts/import_math_data.py）。
        </p>
      ) : (
        <ul className="space-y-3">
          {hits.map((hit) => (
            <li key={hit.chunk_id} className="rounded-2xl border border-[#e6ede8] bg-white p-5 shadow-sm">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#7A9A92]">
                <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">{hit.point_code}</span>
                {hit.theme && <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{hit.theme}</span>}
                {hit.score > 0 && <span>相关度 {hit.score}</span>}
              </div>
              <h3 className="text-base font-semibold text-[#25584B]">{hit.name}</h3>
              {hit.definition && <p className="mt-2 text-sm text-[#3A6B5E] whitespace-pre-wrap">{hit.definition}</p>}
              {hit.standard && (
                <p className="mt-2 text-xs text-[#7A9A92] whitespace-pre-wrap">课标要求：{hit.standard}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
