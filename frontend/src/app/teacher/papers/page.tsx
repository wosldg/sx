"use client";

import { useCallback, useEffect, useState } from "react";

import * as questionApi from "@/lib/api/question";
import type { PaperOut } from "@/lib/api/question";

export default function TeacherPapersPage() {
  const [title, setTitle] = useState("单元检测卷");
  const [scene, setScene] = useState("单元检测");
  const [pointCodes, setPointCodes] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [questionCount, setQuestionCount] = useState(5);
  const [totalScore, setTotalScore] = useState(100);
  const [papers, setPapers] = useState<PaperOut[]>([]);
  const [selected, setSelected] = useState<PaperOut | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadPapers = useCallback(async () => {
    try {
      const res = await questionApi.listPapers(20);
      setPapers(res.items);
      setSelected((prev) => prev ?? res.items[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载试卷失败");
    }
  }, []);

  useEffect(() => {
    void loadPapers();
  }, [loadPapers]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const codes = pointCodes
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const paper = await questionApi.generatePaper({
        title,
        scene,
        mode: "random",
        point_codes: codes,
        difficulty: difficulty || undefined,
        question_count: questionCount,
        total_score: totalScore,
      });
      setSelected(paper);
      setMessage(`已生成试卷「${paper.title}」，共 ${paper.items.length} 题`);
      await loadPapers();
      setSelected(paper);
    } catch (e) {
      setError(e instanceof Error ? e.message : "组卷失败（请确认已有审核通过的试题）");
    } finally {
      setLoading(false);
    }
  }

  async function handlePublish(paperId: string) {
    try {
      const paper = await questionApi.publishPaper(paperId);
      setSelected(paper);
      setMessage("试卷已发布");
      await loadPapers();
    } catch (e) {
      setError(e instanceof Error ? e.message : "发布失败");
    }
  }

  async function handleExport(paperId: string) {
    try {
      const { filename, content } = await questionApi.exportPaper(paperId);
      const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">试卷管理</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">随机组卷、查看试卷结构、发布与导出（粗版导出 Markdown）。</p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl bg-[#e8f5f1] px-4 py-3 text-sm text-[#25584B]">{message}</p>
      )}

      <form onSubmit={handleGenerate} className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-base font-semibold text-[#25584B]">随机组卷</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">试卷标题</span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">场景</span>
            <select
              className="w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={scene}
              onChange={(e) => setScene(e.target.value)}
            >
              {["日常练习", "单元检测", "高考模拟", "学科竞赛"].map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">考点编码（可留空）</span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="H-T0-001-00, ..."
              value={pointCodes}
              onChange={(e) => setPointCodes(e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">难度（可留空）</span>
            <select
              className="w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
            >
              <option value="">不限</option>
              {["L1", "L2", "L3", "L4"].map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">题量</span>
            <input
              type="number"
              min={1}
              max={30}
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value) || 1)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">总分</span>
            <input
              type="number"
              min={10}
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={totalScore}
              onChange={(e) => setTotalScore(Number(e.target.value) || 100)}
            />
          </label>
        </div>
        <div className="mt-4">
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {loading ? "组卷中…" : "一键组卷"}
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-[#25584B]">试卷列表</h2>
          {papers.length === 0 ? (
            <p className="text-sm text-[#7A9A92]">暂无试卷。</p>
          ) : (
            <ul className="space-y-2">
              {papers.map((paper) => (
                <li key={paper.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(paper)}
                    className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
                      selected?.id === paper.id
                        ? "border-[#5a9e8e] bg-[#e8f5f1]"
                        : "border-[#eef4f1] hover:bg-[#f5f7f3]"
                    }`}
                  >
                    <span className="font-medium text-[#25584B]">{paper.title}</span>
                    <span className="ml-2 text-xs text-[#7A9A92]">
                      {paper.items.length} 题 · {paper.total_score} 分 ·{" "}
                      {paper.status === "published" ? "已发布" : "草稿"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-[#25584B]">试卷详情</h2>
          {selected ? (
            <>
              <div className="mb-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4a8e7e]"
                  onClick={() => void handlePublish(selected.id)}
                >
                  发布试卷
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                  onClick={() => void handleExport(selected.id)}
                >
                  导出试卷
                </button>
              </div>
              <ol className="space-y-3">
                {selected.items.map((item) => (
                  <li key={item.question_id} className="rounded-xl border border-[#eef4f1] p-3">
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-[#7A9A92]">
                      <span>第 {item.order_index} 题</span>
                      <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">
                        {item.question_type}
                      </span>
                      <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{item.difficulty}</span>
                      <span>{item.score} 分</span>
                    </div>
                    <p className="text-sm text-[#25584B] whitespace-pre-wrap">{item.stem}</p>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="text-sm text-[#7A9A92]">选择左侧试卷查看详情。</p>
          )}
        </section>
      </div>
    </div>
  );
}
