"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, FileText, Loader2, NotebookPen, PenLine, XCircle } from "lucide-react";

import * as questionApi from "@/lib/api/question";
import type { StudentPaperItem, StudentPaperOut } from "@/lib/api/question";
import * as gradingApi from "@/lib/api/grading";
import type { MyResult } from "@/lib/api/grading";
import MathText from "@/components/common/MathText";
import PageHeader from "@/components/common/PageHeader";
import Skeleton from "@/components/common/Skeleton";
import { GuidedEmpty } from "@/components/common/workspace";
import { ERROR_TYPE_LABEL } from "@/lib/constants";
import { formatTime } from "@/lib/format";
import Reveal from "@/components/motion/Reveal";

const STATUS_LABEL: Record<string, string> = {
  submitted: "待批改",
  grading: "AI 批改中",
  graded: "待老师审核",
  published: "已发布",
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
      <PageHeader
        title="我的试卷"
        description="老师发布到本班的试卷会显示在这里。可在线作答（选择题点选、填空/解答输入文本或上传手写图片），截止前可重新提交。"
      />

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-[#FBECEA] px-4 py-3 text-sm text-[#C4463E]">
          <XCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {loading ? (
        <div role="status" aria-live="polite" className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <span className="sr-only">加载中</span>
        </div>
      ) : papers.length === 0 ? (
        <GuidedEmpty
          title="老师发布后，试卷会出现在这里"
          description="发布到你们班的试卷会按截止时间列在这里，截止前可以重新提交。"
          steps={[
            { icon: <FileText size={18} />, title: "收到试卷", description: "老师把试卷发布到班级后，这里会显示题量与截止时间。" },
            { icon: <PenLine size={18} />, title: "在线作答", description: "选择、填空直接选填；解答题可输入文字或上传手写图片。" },
            { icon: <Clock size={18} />, title: "等待批改", description: "提交后由 AI 批改生成逐题反馈，老师复核后发布结果。" },
            { icon: <NotebookPen size={18} />, title: "查看反馈", description: "结果页看得分与逐题解析，错题自动进入错题本。" },
          ]}
          tip="如果确认已加入班级仍看不到试卷，请让老师在「试卷管理」中确认已发布。"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <section className="panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#2B527F]">试卷列表（{papers.length}）</h2>
              <button
                type="button"
                className="field px-2 py-1 text-xs text-[#335FA3] hover:bg-[#F7FAFE]"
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
                        ? "border-[#3E72BE] bg-[#EAF1FB]"
                        : "border-[#EDF3FA] hover:bg-[#F7FAFE]"
                    }`}
                  >
                    <div className="font-medium text-[#2B527F]">{paper.title}</div>
                    <div className="mt-1 text-xs text-[#5B7496]">
                      {paper.items.length} 题 · {paper.total_score} 分
                      {paper.scene ? ` · ${paper.scene}` : ""}
                      {paper.deadline ? (
                        <span className="text-[#A66A12]">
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

          <section className="panel p-6">
            {selected ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[#2B527F]">{selected.title}</h2>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-[#5B7496]">
                      <span>{selected.items.length} 题</span>
                      <span>总分 {selected.total_score} 分</span>
                      {selected.scene && <span>{selected.scene}</span>}
                      {selected.deadline && (
                        <span className="text-[#A66A12]">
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
                            ? "bg-[#EAF1FB] text-[#335FA3]"
                            : "bg-[#FBF3DF] text-[#A66A12]"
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
                        className="field px-3 py-1.5 text-xs text-[#335FA3] hover:bg-[#F7FAFE]"
                        onClick={() => setShowResult((v) => !v)}
                      >
                        {showResult ? "返回答题" : "查看结果"}
                      </button>
                    )}
                  </div>
                </div>

                {notice && (
                  <p role="status" className="rounded-xl bg-[#EAF1FB] px-4 py-2 text-sm text-[#335FA3]">{notice}</p>
                )}

                {isPublished && showResult ? (
                  <Reveal
                    key={`result-${result.submitted_at ?? result.status ?? "x"}`}
                    selector=":scope > ol > li"
                    stagger={0.03}
                    duration={0.2}
                  >
                  <ol className="space-y-4">
                    {result!.items.map((it) => {
                      const correct = it.score != null && it.score >= it.full_score - 1e-6;
                      return (
                        <li
                          key={`${it.question_id}-${it.order_index}`}
                          className={`rounded-xl border p-4 ${
                            correct ? "border-[#BFE3D1] bg-[#F7FAFE]" : "border-[#F6D8D0] bg-[#FBECEA]"
                          }`}
                        >
                          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-medium text-[#2B527F]">第 {it.order_index} 题</span>
                            <span className={`state-pill animate-pop-once ${correct ? "state-correct" : "state-wrong"}`}>
                              {correct ? <CheckCircle2 size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
                              {correct ? "正确" : "错误"} · {it.score ?? 0} / {it.full_score} 分
                            </span>
                            {it.error_type && (
                              <span className="rounded-full bg-[#F7FAFE] px-2 py-0.5 text-[#A66A12]">
                                {it.error_type} {ERROR_TYPE_LABEL[it.error_type] ?? ""}
                              </span>
                            )}
                          </div>
                          <MathText className="whitespace-pre-wrap text-sm text-[#2B527F]" text={it.stem} />
                          {it.options && it.options.length > 0 && (
                            <div className="mt-2 space-y-1 text-sm text-[#335FA3]">
                              {it.options.map((opt, idx) => (
                                <p key={idx}>
                                  <MathText text={String(opt)} />
                                </p>
                              ))}
                            </div>
                          )}
                          <div className="mt-3 space-y-1 text-sm">
                            <p className="text-[#335FA3]">
                              <span className="text-[#5B7496]">我的答案：</span>
                              {it.student_answer ? <MathText text={it.student_answer} /> : "（未作答）"}
                            </p>
                            {it.answer && (
                              <p className="text-[#335FA3]">
                                <span className="text-[#5B7496]">正确答案：</span>
                                <MathText text={it.answer} />
                              </p>
                            )}
                            {it.feedback && (
                              <p className="text-[#335FA3]">
                                <span className="text-[#5B7496]">老师/AI 反馈：</span>
                                {it.feedback}
                              </p>
                            )}
                          </div>
                          {!correct && it.solution && (
                            <details className="mt-2 text-sm text-[#335FA3]">
                              <summary className="cursor-pointer text-[#335FA3]">查看解析</summary>
                              <MathText className="mt-1 whitespace-pre-wrap" text={it.solution} />
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                  </Reveal>
                ) : (
                  <>
                    {result?.submitted && result.status && result.status !== "published" && (
                      <p className="rounded-xl bg-[#FBF3DF] px-4 py-2 text-xs text-[#A66A12]">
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
                          <li key={`${item.question_id}-${item.order_index}`} className="rounded-xl border border-[#EDF3FA] p-4">
                            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-[#5B7496]">
                              <span className="font-medium text-[#2B527F]">第 {item.order_index} 题</span>
                              <span className="rounded-full bg-[#EAF1FB] px-2 py-0.5 text-[#335FA3]">
                                {item.question_type}
                              </span>
                              <span className="rounded-full bg-[#F7FAFE] px-2 py-0.5">{item.difficulty}</span>
                              <span>{item.score} 分</span>
                            </div>
                            <MathText className="whitespace-pre-wrap text-sm text-[#2B527F]" text={item.stem} />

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
                                          ? "border-[#3E72BE] bg-[#EAF1FB] text-[#2B527F]"
                                          : "border-[#EDF3FA] text-[#335FA3] hover:bg-[#F7FAFE]"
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
                                  className="w-full field px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
                                  placeholder={
                                    item.question_type === "解答"
                                      ? "输入解答过程（支持 LaTeX，如 $x^2-1=0$），或上传手写图片"
                                      : "输入答案（支持 LaTeX），或上传手写图片"
                                  }
                                  value={draft.text}
                                  onChange={(e) => updateDraft(item.question_id, { text: e.target.value })}
                                />
                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="cursor-pointer field px-3 py-1.5 text-xs text-[#335FA3] hover:bg-[#F7FAFE]">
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
                                  <span className="text-xs text-[#5B7496]">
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
                                          className="h-20 w-20 rounded-lg border border-[#E1EAF6] object-cover"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => removeImage(item.question_id, path)}
                                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#C4463E] text-xs text-white"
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

                    <div className="sticky bottom-0 border-t border-[#EDF3FA] bg-white/95">
                      <div
                        className="h-1 w-full overflow-hidden bg-[#EDF3FA]"
                        role="progressbar"
                        aria-label="作答进度"
                        aria-valuemin={0}
                        aria-valuemax={selected.items.length}
                        aria-valuenow={answeredCount}
                      >
                        <div
                          className="h-full rounded-full bg-[#3E72BE] transition-[width] duration-200"
                          style={{
                            width: `${selected.items.length ? Math.round((answeredCount / selected.items.length) * 100) : 0}%`,
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <span className="text-xs tabular-nums text-[#5B7496]">
                          已作答 {answeredCount} / {selected.items.length} 题
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleSubmit()}
                          disabled={submitting}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#3E72BE] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60"
                        >
                          {submitting && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                          {submitting ? "提交中…" : result?.submitted ? "重新提交" : "提交答案"}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="text-sm text-[#5B7496]">选择左侧试卷开始作答。</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}