"use client";

import { useCallback, useEffect, useState } from "react";

import * as questionApi from "@/lib/api/question";
import type { QuestionItem } from "@/lib/api/question";

const DIFFICULTY_OPTIONS = [
  { value: "L1", label: "L1 基础" },
  { value: "L2", label: "L2 提升" },
  { value: "L3", label: "L3 高考仿真" },
  { value: "L4", label: "L4 学科竞赛" },
] as const;

const TYPE_OPTIONS = ["单选", "多选", "填空", "解答", "选做"] as const;
const STATUS_LABEL: Record<string, string> = {
  pending: "待审核",
  approved: "已通过",
  rejected: "已打回",
};

export default function TeacherQuestionsPage() {
  const [pointCodes, setPointCodes] = useState("");
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTY_OPTIONS)[number]["value"]>("L2");
  const [questionType, setQuestionType] = useState<(typeof TYPE_OPTIONS)[number]>("单选");
  const [count, setCount] = useState(2);
  const [scene, setScene] = useState("日常练习");
  const [kind, setKind] = useState<"原创" | "变式" | "压轴">("原创");
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loadingList, setLoadingList] = useState(false);
  const [predictions, setPredictions] = useState<Record<string, string>>({});

  const loadQuestions = useCallback(async (status = statusFilter) => {
    setLoadingList(true);
    try {
      const res = await questionApi.listQuestions({
        review_status: status || undefined,
        limit: 50,
      });
      setQuestions(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载试题失败");
    } finally {
      setLoadingList(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    setGenerating(true);
    try {
      const codes = pointCodes
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const items = await questionApi.generateQuestions({
        point_codes: codes,
        difficulty,
        question_type: questionType,
        count,
        scene,
        kind,
      });
      setMessage(`已生成 ${items.length} 道试题（待审核）`);
      await loadQuestions("");
      setStatusFilter("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setGenerating(false);
    }
  }

  async function handleReview(id: string, decision: "approve" | "reject") {
    setError("");
    try {
      await questionApi.reviewQuestion(id, decision);
      setQuestions((prev) =>
        prev.map((q) =>
          q.id === id
            ? { ...q, review_status: decision === "approve" ? "approved" : "rejected" }
            : q,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "审核失败");
    }
  }

  async function handlePredict(q: QuestionItem) {
    try {
      const res = await questionApi.predictDifficulty({
        stem: q.stem,
        options: q.options,
        solution: q.solution ?? undefined,
        question_type: q.question_type,
      });
      setPredictions((prev) => ({
        ...prev,
        [q.id]: `${res.difficulty}（${res.model}，置信度 ${res.confidence}）`,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "难度预测失败");
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">智能出题</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          输入考点与难度要求生成原创题 / 变式题 / 压轴题，自动预审后由教师人工终审。
        </p>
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
        <h2 className="mb-4 text-base font-semibold text-[#25584B]">出题参数</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">
              考点编码（多个用逗号分隔，可留空）
            </span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="例如 H-T0-001-00, H-T1-002-01"
              value={pointCodes}
              onChange={(e) => setPointCodes(e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">题量</span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              type="number"
              min={1}
              max={10}
              value={count}
              onChange={(e) => setCount(Number(e.target.value) || 1)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">难度</span>
            <select
              className="w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={difficulty}
              onChange={(e) =>
                setDifficulty(e.target.value as (typeof DIFFICULTY_OPTIONS)[number]["value"])
              }
            >
              {DIFFICULTY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">题型</span>
            <select
              className="w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={questionType}
              onChange={(e) => setQuestionType(e.target.value as (typeof TYPE_OPTIONS)[number])}
            >
              {TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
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
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">试题类型</span>
            <select
              className="w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={kind}
              onChange={(e) => setKind(e.target.value as "原创" | "变式" | "压轴")}
            >
              {["原创", "变式", "压轴"].map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-4">
          <button
            type="submit"
            disabled={generating}
            className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {generating ? "生成中…" : "生成试题"}
          </button>
        </div>
      </form>

      <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#25584B]">试题列表</h2>
          <div className="flex items-center gap-2">
            <select
              className="rounded-xl border border-[#d9e5e0] bg-white px-3 py-1.5 text-sm outline-none"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                void loadQuestions(e.target.value);
              }}
            >
              <option value="">全部状态</option>
              <option value="pending">待审核</option>
              <option value="approved">已通过</option>
              <option value="rejected">已打回</option>
            </select>
            <button
              type="button"
              className="rounded-xl border border-[#d9e5e0] px-3 py-1.5 text-sm text-[#3A6B5E] hover:bg-[#f5f7f3]"
              onClick={() => void loadQuestions()}
            >
              刷新
            </button>
          </div>
        </div>

        {loadingList ? (
          <p className="text-sm text-[#7A9A92]">加载中…</p>
        ) : questions.length === 0 ? (
          <p className="text-sm text-[#7A9A92]">暂无试题，请先在上方生成。</p>
        ) : (
          <ul className="space-y-3">
            {questions.map((q) => (
              <li key={q.id} className="rounded-xl border border-[#eef4f1] p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#7A9A92]">
                  <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">
                    {q.question_type}
                  </span>
                  <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{q.difficulty}</span>
                  <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">
                    {STATUS_LABEL[q.review_status] ?? q.review_status}
                  </span>
                  {q.point_code && <span>{q.point_code}</span>}
                </div>
                <p className="text-sm text-[#25584B] whitespace-pre-wrap">{q.stem}</p>
                {q.options?.length > 0 && (
                  <div className="mt-2 space-y-1 text-sm text-[#3A6B5E]">
                    {q.options.map((opt, idx) => (
                      <p key={idx}>{String(opt)}</p>
                    ))}
                  </div>
                )}
                {q.answer && <p className="mt-2 text-xs text-[#7A9A92]">答案：{q.answer}</p>}
                {predictions[q.id] && (
                  <p className="mt-1 text-xs text-[#4a8e7e]">预测难度：{predictions[q.id]}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4a8e7e]"
                    onClick={() => void handleReview(q.id, "approve")}
                  >
                    通过
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                    onClick={() => void handleReview(q.id, "reject")}
                  >
                    打回
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                    onClick={() => void handlePredict(q)}
                  >
                    难度预测
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
