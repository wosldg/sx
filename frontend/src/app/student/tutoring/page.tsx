"use client";

import { useRef, useState } from "react";

import * as correctionApi from "@/lib/api/correction";
import type { DiagnoseResponse } from "@/lib/api/correction";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export default function StudentTutoringPage() {
  const [file, setFile] = useState<File | null>(null);
  const [stepsText, setStepsText] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [pointCode, setPointCode] = useState("");
  const [submissionId, setSubmissionId] = useState<string | undefined>();
  const [diagnosis, setDiagnosis] = useState<DiagnoseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [sessionId, setSessionId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatting, setChatting] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  async function handleDiagnose(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setDiagnosis(null);
    if (!file && !stepsText.trim()) {
      setError("请上传错题解题过程图片或输入解题步骤");
      return;
    }
    setLoading(true);
    try {
      let subId: string | undefined;
      if (file) {
        const rec = await correctionApi.recognizeMathImage(file, {
          textHint: stepsText || undefined,
        });
        subId = rec.submission_id;
        setSubmissionId(subId);
      } else {
        setSubmissionId(undefined);
      }
      const diag = await correctionApi.diagnose({
        submission_id: subId,
        steps_text: subId ? undefined : stepsText,
        question_text: questionText || undefined,
        point_code: pointCode || undefined,
      });
      setDiagnosis(diag);
    } catch (err) {
      setError(err instanceof Error ? err.message : "诊断失败");
    } finally {
      setLoading(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || chatting) return;
    setChatInput("");
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setChatting(true);
    try {
      const context = [
        questionText && `题目：${questionText}`,
        diagnosis?.summary && `诊断摘要：${diagnosis.summary}`,
        diagnosis?.errors?.length
          ? `错误：${diagnosis.errors.map((e) => `${e.error_type}（${e.reason ?? ""}）`).join("；")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      const res = await correctionApi.tutorChat({
        message: text,
        session_id: sessionId,
        submission_id: submissionId,
        context: context || undefined,
      });
      setSessionId(res.session_id);
      setMessages((prev) => [...prev, { role: "assistant", content: res.answer }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: err instanceof Error ? err.message : "辅导请求失败，请重试" },
      ]);
    } finally {
      setChatting(false);
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">错题辅导</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          上传错题解题过程，获取分步诊断；再通过启发式对话引导你自主梳理解题思路。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}

      <form onSubmit={handleDiagnose} className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-base font-semibold text-[#25584B]">上传错题</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">解题过程图片</span>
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
              解题步骤文本（按行分步，占位识别输入）
            </span>
            <textarea
              rows={4}
              className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder={"第一步：求导 f'(x)=2x-2\n第二步：令导数为 0 得 x=1\n第三步：所以单调递增区间为 (1, +∞)"}
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-4">
          <button
            type="submit"
            disabled={loading}
            className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {loading ? "诊断中…" : "开始诊断"}
          </button>
        </div>
      </form>

      {diagnosis && (
        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-base font-semibold text-[#25584B]">诊断结果</h2>
          <p className="text-sm text-[#3A6B5E]">{diagnosis.summary}</p>
          {diagnosis.error_count > 0 && (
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
          )}
          <p className="mt-3 text-xs text-[#7A9A92]">
            诊断结果已自动收录到错题本，可在下方继续请老师引导。
          </p>
        </section>
      )}

      <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        <h2 className="mb-3 text-base font-semibold text-[#25584B]">启发式辅导</h2>
        <div className="mb-3 h-64 space-y-2 overflow-y-auto rounded-xl bg-[#f8fbf9] p-4">
          {messages.length === 0 ? (
            <p className="text-sm text-[#7A9A92]">
              你可以说：「我不知道怎么开始」「这一步为什么错？」，老师会通过提问引导你自己找到思路。
            </p>
          ) : (
            messages.map((msg, idx) => (
              <div
                key={idx}
                className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${
                  msg.role === "user"
                    ? "ml-auto bg-[#5a9e8e] text-white"
                    : "bg-white text-[#25584B] shadow-sm"
                }`}
              >
                {msg.content}
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>
        <form onSubmit={handleSend} className="flex gap-2">
          <input
            className="flex-1 rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
            placeholder="输入你的问题…"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
          />
          <button
            type="submit"
            disabled={chatting}
            className="rounded-xl bg-[#5a9e8e] px-4 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {chatting ? "思考中…" : "发送"}
          </button>
        </form>
      </section>
    </div>
  );
}
