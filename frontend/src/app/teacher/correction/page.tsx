"use client";

import { useState } from "react";

import * as correctionApi from "@/lib/api/correction";
import type { DiagnoseResponse, RecognizeResponse } from "@/lib/api/correction";

export default function TeacherCorrectionPage() {
  const [file, setFile] = useState<File | null>(null);
  const [textHint, setTextHint] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [pointCode, setPointCode] = useState("");
  const [standardSolution, setStandardSolution] = useState("");
  const [recognized, setRecognized] = useState<RecognizeResponse | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnoseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setDiagnosis(null);
    setRecognized(null);
    if (!file && !textHint.trim()) {
      setError("请上传手写解题图片或填写解题过程文本");
      return;
    }
    setLoading(true);
    try {
      let submissionId: string | undefined;
      if (file) {
        const rec = await correctionApi.recognizeMathImage(file, { textHint: textHint || undefined });
        setRecognized(rec);
        submissionId = rec.submission_id;
      }
      const diag = await correctionApi.diagnose({
        submission_id: submissionId,
        steps_text: submissionId ? undefined : textHint,
        question_text: questionText || undefined,
        point_code: pointCode || undefined,
        standard_solution: standardSolution || undefined,
      });
      setDiagnosis(diag);
    } catch (err) {
      setError(err instanceof Error ? err.message : "识别或诊断失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">批改诊断</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          上传学生手写解题图片（粗版占位识别），自动定位错误步骤、错误类型与原因。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}

      <form onSubmit={handleSubmit} className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">手写解题图片</span>
            <input
              type="file"
              accept="image/*"
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">考点编码（可选）</span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="H-T0-001-00"
              value={pointCode}
              onChange={(e) => setPointCode(e.target.value)}
            />
          </label>
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">题目（可选）</span>
            <input
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="例如：求函数 f(x)=x^2-2x 的单调区间"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
            />
          </label>
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">
              解题过程文本（占位识别输入，按行分步）
            </span>
            <textarea
              rows={4}
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder={"第一步：求导 f'(x)=2x-2\n第二步：令导数为 0 得 x=1"}
              value={textHint}
              onChange={(e) => setTextHint(e.target.value)}
            />
          </label>
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">标准解法（可选）</span>
            <textarea
              rows={3}
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="用于对照诊断的标准解题过程"
              value={standardSolution}
              onChange={(e) => setStandardSolution(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-4">
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {loading ? "识别诊断中…" : "开始识别与诊断"}
          </button>
        </div>
      </form>

      {recognized && (
        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-base font-semibold text-[#25584B]">识别结果</h2>
          <p className="text-sm text-[#7A9A92]">
            状态：{recognized.status}
            {recognized.note ? ` · ${recognized.note}` : ""}
          </p>
          {recognized.structured_steps.length > 0 && (
            <ol className="mt-3 space-y-1 text-sm text-[#25584B]">
              {recognized.structured_steps.map((step, idx) => (
                <li key={idx}>
                  第 {step.index ?? idx + 1} 步：{step.content}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {diagnosis && (
        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-base font-semibold text-[#25584B]">诊断结果</h2>
          <p className="text-sm text-[#3A6B5E]">{diagnosis.summary}</p>
          {diagnosis.error_count > 0 ? (
            <ul className="mt-4 space-y-3">
              {diagnosis.errors.map((err, idx) => (
                <li key={idx} className="rounded-xl border border-[#eef4f1] p-3 text-sm">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-[#FDE8E0] px-2 py-0.5 text-[#C0563E]">
                      {err.error_type}
                    </span>
                    {err.step_index != null && <span>第 {err.step_index} 步</span>}
                    {err.location && <span className="text-[#7A9A92]">{err.location}</span>}
                  </div>
                  <p className="text-[#3A6B5E]">{err.reason}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-[#7A9A92]">未发现明显错误。</p>
          )}
          {diagnosis.weak_points.length > 0 && (
            <p className="mt-3 text-xs text-[#7A9A92]">关联薄弱考点：{diagnosis.weak_points.join("、")}</p>
          )}
        </section>
      )}
    </div>
  );
}
