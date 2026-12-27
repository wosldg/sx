"use client";

import { useCallback, useEffect, useState } from "react";

import * as lessonPlanApi from "@/lib/api/lessonPlan";
import type { LessonPlan } from "@/lib/api/lessonPlan";

const LESSON_TYPES = ["新授课", "习题课", "试卷讲评课", "高三复习课"] as const;

export default function TeacherLessonPlansPage() {
  const [topic, setTopic] = useState("函数单调性");
  const [lessonType, setLessonType] = useState<(typeof LESSON_TYPES)[number]>("新授课");
  const [pointCodes, setPointCodes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [plans, setPlans] = useState<LessonPlan[]>([]);
  const [selected, setSelected] = useState<LessonPlan | null>(null);

  const loadPlans = useCallback(async () => {
    try {
      const res = await lessonPlanApi.listLessonPlans(20);
      setPlans(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载教案失败");
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const codes = pointCodes
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const plan = await lessonPlanApi.generateLessonPlan({
        topic: topic.trim(),
        lesson_type: lessonType,
        point_codes: codes,
      });
      setSelected(plan);
      await loadPlans();
    } catch (e) {
      setError(e instanceof Error ? e.message : "教案生成失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">教案生成</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          输入授课课题与课型，基于考点知识库自动生成结构化完整教案。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}

      <form onSubmit={handleGenerate} className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        <div className="grid gap-4 md:grid-cols-3">
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">授课课题</span>
            <input
              required
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">课型</span>
            <select
              className="w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={lessonType}
              onChange={(e) => setLessonType(e.target.value as (typeof LESSON_TYPES)[number])}
            >
              {LESSON_TYPES.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">考点编码（可选）</span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="H-T0-001-00"
              value={pointCodes}
              onChange={(e) => setPointCodes(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-4">
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {loading ? "生成中…" : "生成教案"}
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-[#25584B]">历史教案</h2>
          {plans.length === 0 ? (
            <p className="text-sm text-[#7A9A92]">暂无教案。</p>
          ) : (
            <ul className="space-y-2">
              {plans.map((plan) => (
                <li key={plan.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(plan)}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
                      selected?.id === plan.id
                        ? "border-[#5a9e8e] bg-[#e8f5f1]"
                        : "border-[#eef4f1] hover:bg-[#f5f7f3]"
                    }`}
                  >
                    <span className="font-medium text-[#25584B]">{plan.topic}</span>
                    <span className="ml-2 text-xs text-[#7A9A92]">{plan.lesson_type}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="mb-4 text-base font-semibold text-[#25584B]">教案预览</h2>
          {selected ? (
            <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-xl bg-[#f8fbf9] p-4 text-sm leading-relaxed text-[#25584B]">
              {selected.full_text ?? JSON.stringify(selected.content, null, 2)}
            </pre>
          ) : (
            <p className="text-sm text-[#7A9A92]">选择左侧教案或生成新教案后预览。</p>
          )}
        </section>
      </div>
    </div>
  );
}
