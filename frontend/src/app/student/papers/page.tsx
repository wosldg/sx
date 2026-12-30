"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import * as questionApi from "@/lib/api/question";
import type { StudentPaperItem, StudentPaperOut } from "@/lib/api/question";
import * as gradingApi from "@/lib/api/grading";
import type { MyResult } from "@/lib/api/grading";
import MathText from "@/components/common/MathText";

function formatTime(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_LABEL: Record<string, string> = {
  submitted: "待批改",
  grading: "AI 批改中",
  graded: "待老师审核",
  published: "已发布",
};

const ERROR_TYPE_LABEL: Record<string, string> = {
  E1: "概念偏差",
  E2: "公式误用",
  E3: "运算失误",
  E4: "逻辑漏洞",
  E5: "审题遗漏",
  E6: "方法选错",
  E7: "书写规范",
};

interface DraftAnswer {
  text: string;
  images: string[];
  /** 图片相对路径 -> 预览 URL（本地 objectURL 或 /uploads 路径） */
  previews: Record<string, string>;
}

const EMPTY_DRAFT: DraftAnswer = { text: "", images: [], previews: {} };

function optionLetter(opt: string, idx: number): string {
  const m = opt.match(/^\s*([A-Ha-h])[.、．:：)）\s]/);
  if (m) return m[1].toUpperCase();
  return String.fromCharCode(65 + idx);
}

export default function StudentPapersPage() {
  const [papers, setPapers] = useState<StudentPaperOut[]>([]);
  const [selected, setSelected] = useState<StudentPaperOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, DraftAnswer>>({});
  const [result, setResult] = useState<MyResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingQid, setUploadingQid] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [notice, setNotice] = useState("");

  const loadPapers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await questionApi.listStudentPapers();
      setPapers(res.items);
      setSelected((prev) => {
        if (prev) {
          const found = res.items.find((p) => p.id === prev.id);
          if (found) return found;
        }
        return res.items[0] ?? null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载试卷失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPapers();
  }, [loadPapers]);

  const loadResult = useCallback(async (paperId: string) => {
    try {
      const res = await gradingApi.getMyResult(paperId);
      setResult(res);
    } catch {
      setResult(null);
    }
  }, []);

  useEffect(() => {
    if (!selected) return;
    setDrafts({});
    setShowResult(false);
    setNotice("");
    void loadResult(selected.id);
  }, [selected, loadResult]);

  const answeredCount = useMemo(() => {
    if (!selected) return 0;
    return selected.items.filter((it) => {
      const d = drafts[it.question_id];
      return d && (d.text.trim() || d.images.length > 0);
    }).length;
  }, [selected, drafts]);

  function updateDraft(qid: string, patch: Partial<DraftAnswer>) {
    setDrafts((prev) => ({ ...prev, [qid]: { ...(prev[qid] ?? EMPTY_DRAFT), ...patch } }));
  }

  function toggleChoice(item: StudentPaperItem, letter: string) {
    const cur = drafts[item.question_id] ?? EMPTY_DRAFT;
    if (item.question_type === "多选") {
      const set = new Set(cur.text.split("").filter((c) => c >= "A" && c <= "H"));
      if (set.has(letter)) set.delete(letter);
      else set.add(letter);
      updateDraft(item.question_id, { text: Array.from(set).sort().join("") });
    } else {
      updateDraft(item.question_id, { text: letter });
    }
  }

  async function handleUpload(qid: string, files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploadingQid(qid);
    setError("");
    try {
      const cur = drafts[qid] ?? EMPTY_DRAFT;
      const nextImages = [...cur.images];
      const nextPreviews = { ...cur.previews };
      for (const file of Array.from(files).slice(0, 6 - cur.images.length)) {
        const uploaded = await gradingApi.uploadAnswerImage(file);
        nextImages.push(uploaded.path);
        nextPreviews[uploaded.path] = uploaded.url;
      }
      updateDraft(qid, { images: nextImages, previews: nextPreviews });
    } catch (e) {
      setError(e instanceof Error ? e.message : "图片上传失败");
    } finally {
      setUploadingQid(null);
    }
  }

  function removeImage(qid: string, path: string) {
    const cur = drafts[qid] ?? EMPTY_DRAFT;
    const previews = { ...cur.previews };
    delete previews[path];
    updateDraft(qid, { images: cur.images.filter((p) => p !== path), previews });
  }

  async function handleSubmit() {
    if (!selected) return;
    if (answeredCount === 0) {
      setError("请至少作答一题再提交");
      return;
    }
    if (!window.confirm(`确认提交？已作答 ${answeredCount}/${selected.items.length} 题。截止前可重新提交覆盖。`)) {
      return;
    }
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const answers: Record<string, gradingApi.SubmitAnswer> = {};
      for (const item of selected.items) {
        const d = drafts[item.question_id];
        if (!d) continue;
        const text = d.text.trim();
        if (!text && d.images.length === 0) continue;
        answers[item.question_id] = { text, images: d.images };
      }
      await gradingApi.submitPaper(selected.id, answers);
      setNotice("提交成功，正在批改中…");
      setDrafts({});
      await loadResult(selected.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  }

  const isPublished = result?.status === "published" && result.items.length > 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#25584B]">我的试卷</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          老师发布到本班的试卷会显示在这里。可在线作答（选择题点选、填空/解答输入文本或上传手写图片），截止前可重新提交。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-[#7A9A92]">加载中…</p>
      ) : papers.length === 0 ? (
        <div className="rounded-2xl border border-[#e6ede8] bg-white p-8 text-center text-sm text-[#7A9A92]">
          暂无已发布的试卷。请等待老师发布，或确认你已加入对应班级。
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <section className="rounded-2xl border border-[#e6ede8] bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#25584B]">试卷列表（{papers.length}）</h2>
              <button
                type="button"
                className="rounded-lg border border-[#d9e5e0] px-2 py-1 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                onClick={() => void loadPapers()}
              >
                刷新
              </button>
            </div>
            <ul className="space-y-2">
              {papers.map((paper) => (
                <li key={paper.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(paper)}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                      selected?.id === paper.id
                        ? "border-[#5a9e8e] bg-[#e8f5f1]"
                        : "border-[#eef4f1] hover:bg-[#f5f7f3]"
                    }`}
                  >
                    <div className="font-medium text-[#25584B]">{paper.title}</div>
                    <div className="mt-1 text-xs text-[#7A9A92]">
                      {paper.items.length} 题 · {paper.total_score} 分
                      {paper.scene ? ` · ${paper.scene}` : ""}
                      {paper.deadline ? (
                        <span className="text-[#B26A00]">
                          {" "}
                          · 截止 {formatTime(paper.deadline)}
                        </span>
                      ) : null}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
            {selected ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[#25584B]">{selected.title}</h2>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-[#7A9A92]">
                      <span>{selected.items.length} 题</span>
                      <span>总分 {selected.total_score} 分</span>
                      {selected.scene && <span>{selected.scene}</span>}
                      {selected.deadline && (
                        <span className="text-[#B26A00]">
                          作答截止：{formatTime(selected.deadline)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {result?.submitted && result.status && (
                      <span
                        className={`rounded-full px-3 py-1 text-xs ${
                          result.status === "published"
                            ? "bg-[#e8f5f1] text-[#3A6B5E]"
                            : "bg-[#FFF4E0] text-[#B26A00]"
                        }`}
                      >
                        {STATUS_LABEL[result.status] ?? result.status}
                        {result.status === "published" && result.total_score != null
                          ? ` · ${result.total_score} 分`
                          : ""}
                      </span>
                    )}
                    {isPublished && (
                      <button
                        type="button"
                        className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                        onClick={() => setShowResult((v) => !v)}
                      >
                        {showResult ? "返回答题" : "查看结果"}
                      </button>
                    )}
                  </div>
                </div>

                {notice && (
                  <p className="rounded-xl bg-[#e8f5f1] px-4 py-2 text-sm text-[#3A6B5E]">{notice}</p>
                )}

                {isPublished && showResult ? (
                  <ol className="space-y-4">
                    {result!.items.map((it) => {
                      const correct = it.score != null && it.score >= it.full_score - 1e-6;
                      return (
                        <li
                          key={`${it.question_id}-${it.order_index}`}
                          className={`rounded-xl border p-4 ${
                            correct ? "border-[#b9e2d6] bg-[#f4fbf8]" : "border-[#f3c9bd] bg-[#fff8f5]"
                          }`}
                        >
                          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-medium text-[#25584B]">第 {it.order_index} 题</span>
                            <span
                              className={`rounded-full px-2 py-0.5 ${
                                correct ? "bg-[#d9f2e8] text-[#2f7a63]" : "bg-[#FDE8E0] text-[#C0563E]"
                              }`}
                            >
                              {it.score ?? 0} / {it.full_score} 分
                            </span>
                            {it.error_type && (
                              <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5 text-[#B26A00]">
                                {it.error_type} {ERROR_TYPE_LABEL[it.error_type] ?? ""}
                              </span>
                            )}
                          </div>
                          <MathText className="whitespace-pre-wrap text-sm text-[#25584B]" text={it.stem} />
                          {it.options && it.options.length > 0 && (
                            <div className="mt-2 space-y-1 text-sm text-[#3A6B5E]">
                              {it.options.map((opt, idx) => (
                                <p key={idx}>
                                  <MathText text={String(opt)} />
                                </p>
                              ))}
                            </div>
                          )}
                          <div className="mt-3 space-y-1 text-sm">
                            <p className="text-[#3A6B5E]">
                              <span className="text-[#7A9A92]">我的答案：</span>
                              {it.student_answer ? <MathText text={it.student_answer} /> : "（未作答）"}
                            </p>
                            {it.answer && (
                              <p className="text-[#3A6B5E]">
                                <span className="text-[#7A9A92]">正确答案：</span>
                                <MathText text={it.answer} />
                              </p>
                            )}
                            {it.feedback && (
                              <p className="text-[#3A6B5E]">
                                <span className="text-[#7A9A92]">老师/AI 反馈：</span>
                                {it.feedback}
                              </p>
                            )}
                          </div>
                          {!correct && it.solution && (
                            <details className="mt-2 text-sm text-[#3A6B5E]">
                              <summary className="cursor-pointer text-[#4a8e7e]">查看解析</summary>
                              <MathText className="mt-1 whitespace-pre-wrap" text={it.solution} />
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <>
                    {result?.submitted && result.status && result.status !== "published" && (
                      <p className="rounded-xl bg-[#FFF4E0] px-4 py-2 text-xs text-[#B26A00]">
                        {STATUS_LABEL[result.status] ?? result.status}
                        {result.note ? ` · ${result.note}` : ""}
                        。截止前可重新提交覆盖。
                      </p>
                    )}
                    <ol className="space-y-4">
                      {selected.items.map((item) => {
                        const draft = drafts[item.question_id] ?? EMPTY_DRAFT;
                        const isChoice = item.question_type === "单选" || item.question_type === "多选";
                        return (
                          <li key={`${item.question_id}-${item.order_index}`} className="rounded-xl border border-[#eef4f1] p-4">
                            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#7A9A92]">
                              <span className="font-medium text-[#25584B]">第 {item.order_index} 题</span>
                              <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">
                                {item.question_type}
                              </span>
                              <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{item.difficulty}</span>
                              <span>{item.score} 分</span>
                            </div>
                            <MathText className="whitespace-pre-wrap text-sm text-[#25584B]" text={item.stem} />

                            {isChoice ? (
                              <div className="mt-3 space-y-2">
                                {(item.options ?? []).map((opt, idx) => {
                                  const letter = optionLetter(String(opt), idx);
                                  const checked = draft.text.includes(letter);
                                  return (
                                    <label
                                      key={idx}
                                      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
                                        checked
                                          ? "border-[#5a9e8e] bg-[#e8f5f1] text-[#25584B]"
                                          : "border-[#eef4f1] text-[#3A6B5E] hover:bg-[#f5f7f3]"
                                      }`}
                                    >
                                      <input
                                        type={item.question_type === "多选" ? "checkbox" : "radio"}
                                        name={`q-${item.question_id}`}
                                        className="mt-1"
                                        checked={checked}
                                        onChange={() => toggleChoice(item, letter)}
                                      />
                                      <MathText text={String(opt)} />
                                    </label>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="mt-3 space-y-2">
                                <textarea
                                  rows={item.question_type === "解答" ? 4 : 2}
                                  className="w-full rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
                                  placeholder={
                                    item.question_type === "解答"
                                      ? "输入解答过程（支持 LaTeX，如 $x^2-1=0$），或上传手写图片"
                                      : "输入答案（支持 LaTeX），或上传手写图片"
                                  }
                                  value={draft.text}
                                  onChange={(e) => updateDraft(item.question_id, { text: e.target.value })}
                                />
                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="cursor-pointer rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]">
                                    {uploadingQid === item.question_id ? "上传中…" : "上传手写图片"}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      multiple
                                      className="hidden"
                                      disabled={uploadingQid === item.question_id || draft.images.length >= 6}
                                      onChange={(e) => {
                                        void handleUpload(item.question_id, e.target.files);
                                        e.target.value = "";
                                      }}
                                    />
                                  </label>
                                  <span className="text-xs text-[#7A9A92]">
                                    最多 6 张（已上传 {draft.images.length} 张）
                                  </span>
                                </div>
                                {draft.images.length > 0 && (
                                  <div className="flex flex-wrap gap-2">
                                    {draft.images.map((path) => (
                                      <div key={path} className="relative">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={draft.previews[path] ?? `/uploads/${path}`}
                                          alt="手写答案"
                                          className="h-20 w-20 rounded-lg border border-[#e6ede8] object-cover"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => removeImage(item.question_id, path)}
                                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#C0563E] text-xs text-white"
                                          aria-label="删除图片"
                                        >
                                          ×
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>

                    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-[#eef4f1] bg-white/95 py-3">
                      <span className="text-xs text-[#7A9A92]">
                        已作答 {answeredCount} / {selected.items.length} 题
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSubmit()}
                        disabled={submitting}
                        className="rounded-xl bg-[#5a9e8e] px-5 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
                      >
                        {submitting ? "提交中…" : result?.submitted ? "重新提交" : "提交答案"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#7A9A92]">选择左侧试卷开始作答。</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}