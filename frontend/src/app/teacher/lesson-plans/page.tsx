"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import * as lessonPlanApi from "@/lib/api/lessonPlan";
import type { LessonPlan } from "@/lib/api/lessonPlan";
import EmptyState from "@/components/common/EmptyState";
import PageHeader from "@/components/common/PageHeader";
import Skeleton from "@/components/common/Skeleton";
import { AlertBar } from "@/components/common/ui-kit";
import DerivationLoader from "@/components/motion/DerivationLoader";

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
      <PageHeader
        title="教案生成"
        description="输入授课课题与课型，基于考点知识库自动生成结构化完整教案。"
      />

      {error && <AlertBar tone="error">{error}</AlertBar>}

      <form onSubmit={handleGenerate} className="panel p-6">
        <div className="grid gap-4 md:grid-cols-3">
          <label>
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">
              授课课题 <span className="text-[#C4463E]" aria-hidden="true">*</span>
            </span>
            <input
              required
              className="w-full field px-3 py-2 text-sm"
              placeholder="例如：函数单调性"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-[#335FA3] sm:text-sm">课型</span>
            <select
              className="w-full field bg-white px-3 py-2 text-sm"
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
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">考点编码（可选）</span>
            <input
              className="w-full field px-3 py-2 text-sm"
              placeholder="如 H-T0-001-00（多个用逗号分隔）"
              value={pointCodes}
              onChange={(e) => setPointCodes(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loading || !topic.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#3E72BE] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60"
          >
            {loading && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {loading ? "生成中…" : "生成教案"}
          </button>
          {loading ? (
            <DerivationLoader compact stages={["正在梳理课标要求", "正在编排教学环节", "正在生成分层练习"]} />
          ) : (
            <span className="text-xs text-[#6B7E96]">生成后可在右侧预览，历史教案可随时回看</span>
          )}
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="panel p-6">
          <h2 className="mb-4 text-base font-semibold text-[#2B527F]">历史教案</h2>
          {loading && plans.length === 0 ? (
            <div role="status" className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <span className="sr-only">正在加载历史教案</span>
            </div>
          ) : plans.length === 0 ? (
            <EmptyState title="暂无教案" description="在上方填写课题与课型，生成第一份教案。" className="py-8" />
          ) : (
            <ul className="space-y-2">
              {plans.map((plan) => (
                <li key={plan.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(plan)}
                    aria-pressed={selected?.id === plan.id}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                      selected?.id === plan.id
                        ? "border-[#3E72BE] bg-[#EAF1FB]"
                        : "border-[#EDF3FA] hover:bg-[#F7FAFE]"
                    }`}
                  >
                    <span className="font-medium text-[#2B527F]">{plan.topic}</span>
                    <span className="ml-2 text-xs text-[#5B7496]">{plan.lesson_type}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel p-6 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#2B527F]">教案预览</h2>
            {selected && (
              <span className="rounded-full bg-[#F7FAFE] px-2.5 py-0.5 text-[11px] text-[#5B7496]">
                只读预览 · {selected.topic} · {selected.lesson_type}
              </span>
            )}
          </div>
          {selected ? (
            <pre
              aria-label="教案预览内容"
              className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-xl border border-[#EDF3FA] bg-[#F7FAFE] p-4 text-sm leading-relaxed text-[#2B527F]"
            >
              {selected.full_text ?? JSON.stringify(selected.content, null, 2)}
            </pre>
          ) : (
            <div className="rounded-xl border border-dashed border-[#D7E5F7] bg-[#F7FAFE] px-4 py-12 text-center text-sm text-[#5B7496]">
              选择左侧历史教案，或在上方生成新教案后在此预览。
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
