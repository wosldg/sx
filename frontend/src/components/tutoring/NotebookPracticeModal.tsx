"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ImagePlus,
  Loader2,
  PenLine,
  Upload,
  X,
  XCircle,
} from "lucide-react";

import MathText from "@/components/common/MathText";
import * as correctionApi from "@/lib/api/correction";
import type { NotebookCheckResponse } from "@/lib/api/correction";
import type { StudyNotebookItem } from "@/lib/api/study-notebook";

interface NotebookPracticeModalProps {
  item: StudyNotebookItem | null;
  onClose: () => void;
  /** 答对并标记已掌握后回调，调用方据此更新列表打勾状态 */
  onMastered: (item: StudyNotebookItem) => void;
}

type InputMode = "text" | "image";
type QuestionKind = "single" | "multi" | "fill" | "solution" | "open";

interface ChoiceOption {
  letter: string;
  text: string;
}

const QUESTION_KIND_LABEL: Record<QuestionKind, string> = {
  single: "单选题",
  multi: "多选题",
  fill: "填空题",
  solution: "解答题",
  open: "题目",
};

/** 依据题型字段（兼容选项推断）判定作答形式 */
function resolveQuestionKind(item: StudyNotebookItem): QuestionKind {
  const raw = (item.question_type ?? "").trim();
  if (/多选|不定项/.test(raw)) return "multi";
  if (/单选|选择|判断/.test(raw)) return "single";
  if (/填空/.test(raw)) return "fill";
  if (/解答|简答|计算|证明|应用/.test(raw)) return "solution";
  if ((item.options?.length ?? 0) >= 2) return "single";
  return "open";
}

/** 统一选项结构：兼容带 "A. xxx" 前缀与不带前缀两种存储格式 */
function normalizeOptions(options?: string[]): ChoiceOption[] {
  return (options ?? [])
    .map((raw, idx) => {
      const value = String(raw ?? "").trim();
      const m = value.match(/^([A-Ha-h])\s*[.、．:：)）]\s*(.*)$/s);
      const letter = (m ? m[1] : String.fromCharCode(65 + idx)).toUpperCase();
      const text = m ? m[2].trim() : value;
      return { letter, text: text || value };
    })
    .filter((opt) => Boolean(opt.letter));
}

/** 填空题题干：把横线（连续下划线）渲染为醒目空位 */
function FillStem({ text }: { text: string }) {
  const parts = text.split(/(_{2,}|＿{2,})/g);
  return (
    <>
      {parts.map((part, idx) => {
        if (/^(_{2,}|＿{2,})$/.test(part)) {
          return (
            <span
              key={idx}
              aria-label="填空处"
              className="mx-1 inline-block h-5 min-w-[4.5rem] border-b-2 border-[#3E72BE] align-middle"
            />
          );
        }
        return part ? <MathText key={idx} text={part} /> : null;
      })}
    </>
  );
}

/**
 * 错题本「去做错题」弹窗：
 * 按题型同步展示（选择题显示选项、填空题显示空位与填空作答），
 * 支持在线作答或上传作答图片（先识别为文本，可手动修正），
 * 提交后由后端核对；回答正确即把该错题标记为已掌握。
 */
export default function NotebookPracticeModal(props: NotebookPracticeModalProps) {
  if (!props.item) return null;
  return (
    <NotebookPracticeModalContent
      key={`${props.item.source}-${props.item.id}`}
      item={props.item}
      onClose={props.onClose}
      onMastered={props.onMastered}
    />
  );
}

function NotebookPracticeModalContent({
  item,
  onClose,
  onMastered,
}: {
  item: StudyNotebookItem;
  onClose: () => void;
  onMastered: (item: StudyNotebookItem) => void;
}) {
  const [mode, setMode] = useState<InputMode>("text");
  const [answerText, setAnswerText] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [recognizing, setRecognizing] = useState(false);
  const [extractedText, setExtractedText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<NotebookCheckResponse | null>(null);
  const [error, setError] = useState("");
  const reqRef = useRef(0);
  const previewRef = useRef("");

  const kind = useMemo(() => resolveQuestionKind(item), [item]);
  const options = useMemo(() => normalizeOptions(item.options), [item.options]);
  const isChoice = kind === "single" || kind === "multi";
  const hasOptions = isChoice && options.length > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  function toggleOption(letter: string) {
    setResult(null);
    setError("");
    setSelected((prev) => {
      if (kind === "multi") {
        return prev.includes(letter)
          ? prev.filter((l) => l !== letter)
          : [...prev, letter].sort();
      }
      return [letter];
    });
  }

  async function handleFileChange(f: File | null) {
    reqRef.current += 1;
    const reqId = reqRef.current;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    setFile(f);
    setExtractedText("");
    setResult(null);
    setError("");
    if (!f) {
      setPreview("");
      previewRef.current = "";
      setRecognizing(false);
      return;
    }
    const url = URL.createObjectURL(f);
    previewRef.current = url;
    setPreview(url);
    setRecognizing(true);
    try {
      const rec = await correctionApi.recognizeMathImage(f, {
        textHint: item.question || undefined,
      });
      if (reqRef.current !== reqId) return;
      const steps = (rec.structured_steps || [])
        .map((s) => (s.content || "").trim())
        .filter(Boolean)
        .join("\n");
      const text = (rec.recognized_text || "").trim() || steps || (rec.latex || "").trim();
      setExtractedText(text);
      if (!text) {
        setError("图片识别结果为空，请手动填写识别文本或更换更清晰的图片。");
      }
    } catch (e) {
      if (reqRef.current !== reqId) return;
      setError(
        e instanceof Error
          ? `图片识别失败：${e.message}。你可以在下方手动填写答案文本。`
          : "图片识别失败，请在下方手动填写答案文本。",
      );
    } finally {
      if (reqRef.current === reqId) setRecognizing(false);
    }
  }

  function collectAnswer(): string {
    if (mode === "image") return extractedText.trim();
    if (hasOptions) return selected.join("");
    return answerText.trim();
  }

  function missingAnswerMessage(): string {
    if (mode === "image") {
      return "请先上传作答图片并等待识别，或在识别结果中手动填写答案。";
    }
    if (hasOptions) {
      return kind === "multi" ? "请至少选择一个选项。" : "请选择一个选项。";
    }
    if (kind === "fill") return "请填写横线上的答案。";
    if (kind === "single" || kind === "multi") return "请填写所选选项字母（如 B）。";
    return "请先填写你的答案。";
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const text = collectAnswer();
    if (!text) {
      setError(missingAnswerMessage());
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await correctionApi.checkNotebookAnswer({
        source: item.source,
        item_id: item.id,
        answer_text: text,
      });
      setResult(res);
      if (res.correct) onMastered(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : "答案核对失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  const canRetry = !result || !result.correct;
  const answerLabel =
    kind === "fill" ? "你的答案（填空）" : kind === "solution" ? "你的解答" : "你的答案";
  const answerPlaceholder =
    kind === "fill"
      ? "请填写横线上的最终答案（多个空用逗号分隔）"
      : kind === "solution"
        ? "请写出最终答案，也可写出关键解题过程。"
        : kind === "single" || kind === "multi"
          ? "该题为选择题，请填写选项字母（如 B）。"
          : "请填写你的答案。";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="去做错题"
        className="flex max-h-[90vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E1EAF6] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-[#2B527F]">去做错题</span>
            <span className="rounded-full bg-[#EAF1FB] px-2 py-0.5 text-[11px] text-[#335FA3]">
              {item.topic || "未标注考点"}
            </span>
            {item.error_type && (
              <span className="rounded-full bg-[#FBECEA] px-2 py-0.5 text-[11px] text-[#C4463E]">
                {item.error_type}
              </span>
            )}
            {item.mastered && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F5EE] px-2 py-0.5 text-[11px] font-medium text-[#2E7D5B]">
                <CheckCircle2 size={11} /> 已掌握
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="cursor-pointer border-none bg-transparent p-1 text-[#5B7496] hover:text-[#2B527F]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-4 rounded-xl bg-[#F7FAFE] px-4 py-3">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <p className="text-xs font-medium text-[#5B7496]">题目</p>
              <span className="rounded-full bg-[#EAF1FB] px-2 py-0.5 text-[11px] text-[#335FA3]">
                {QUESTION_KIND_LABEL[kind]}
              </span>
              {kind === "multi" && (
                <span className="text-[11px] text-[#5B7496]">可选择多个选项</span>
              )}
            </div>
            {kind === "fill" ? (
              <div className="whitespace-pre-wrap text-sm leading-7 text-[#2B527F]">
                <FillStem text={item.question || "（该错题未记录题目内容）"} />
              </div>
            ) : (
              <MathText
                className="whitespace-pre-wrap text-sm leading-7 text-[#2B527F]"
                text={item.question || "（该错题未记录题目内容）"}
              />
            )}
          </div>

          {result && (
            <div
              className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
                result.correct
                  ? "border-[#CDE8D8] bg-[#F0FAF4] text-[#246B4C]"
                  : "border-[#F3D5CF] bg-[#FDF3F0] text-[#B0553F]"
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {result.correct ? <CheckCircle2 size={17} /> : <XCircle size={17} />}
                <span>{result.correct ? "回答正确，已掌握！" : "回答还不正确，再试一次"}</span>
              </div>
              {result.feedback && (
                <p className="mt-1.5 whitespace-pre-wrap leading-6">
                  <MathText text={result.feedback} />
                </p>
              )}
              {!result.correct && result.correct_answer && (
                <p className="mt-2 text-xs leading-5 text-[#8A5A4E]">
                  参考答案：
                  <MathText text={result.correct_answer} />
                </p>
              )}
              {result.correct && result.solution && (
                <details className="mt-2 text-xs leading-6 text-[#2E6B4F]">
                  <summary className="cursor-pointer font-medium">查看解析</summary>
                  <div className="mt-1 whitespace-pre-wrap">
                    <MathText text={result.solution} />
                  </div>
                </details>
              )}
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mb-4 rounded-xl bg-[#FBECEA] px-4 py-2.5 text-sm text-[#C4463E]"
            >
              {error}
            </p>
          )}

          {canRetry && (
            <form onSubmit={handleSubmit}>
              <div className="mb-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setMode("text")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                    mode === "text"
                      ? "border-[#3E72BE] bg-[#EAF1FB] text-[#335FA3]"
                      : "border-[#E1EAF6] bg-white text-[#5B7496]"
                  }`}
                >
                  <PenLine size={13} /> 在线填写
                </button>
                <button
                  type="button"
                  onClick={() => setMode("image")}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                    mode === "image"
                      ? "border-[#3E72BE] bg-[#EAF1FB] text-[#335FA3]"
                      : "border-[#E1EAF6] bg-white text-[#5B7496]"
                  }`}
                >
                  <ImagePlus size={13} /> 上传作答图片
                </button>
              </div>

              {mode === "text" ? (
                hasOptions ? (
                  <div>
                    <span className="mb-1.5 block text-sm font-medium text-[#335FA3]">
                      {kind === "multi" ? "选择正确选项（可多选）" : "选择正确选项"}
                    </span>
                    <div className="space-y-2">
                      {options.map((opt) => {
                        const active = selected.includes(opt.letter);
                        return (
                          <button
                            key={opt.letter}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleOption(opt.letter)}
                            className={`flex w-full cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                              active
                                ? "border-[#3E72BE] bg-[#EAF1FB] text-[#2B527F]"
                                : "border-[#E1EAF6] bg-white text-[#335FA3] hover:bg-[#F7FAFE]"
                            }`}
                          >
                            <span
                              className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center border text-[11px] font-semibold ${
                                kind === "multi" ? "rounded-md" : "rounded-full"
                              } ${
                                active
                                  ? "border-[#3E72BE] bg-[#3E72BE] text-white"
                                  : "border-[#B9CFEA] text-[#5B7496]"
                              }`}
                            >
                              {active ? <Check size={12} /> : opt.letter}
                            </span>
                            <span className="flex-1 leading-6">
                              <span className="mr-1 font-medium">{opt.letter}.</span>
                              <MathText text={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {selected.length > 0 && (
                      <p className="mt-2 text-xs text-[#5B7496]">
                        已选：{selected.join("、")}
                      </p>
                    )}
                  </div>
                ) : kind === "fill" ? (
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-[#335FA3]">
                      {answerLabel}
                    </span>
                    <input
                      type="text"
                      value={answerText}
                      onChange={(e) => {
                        setAnswerText(e.target.value);
                        setResult(null);
                        setError("");
                      }}
                      placeholder={answerPlaceholder}
                      className="w-full rounded-xl border border-[#E1EAF6] bg-white px-3 py-2.5 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]"
                    />
                  </label>
                ) : (
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-[#335FA3]">
                      {answerLabel}
                    </span>
                    <textarea
                      rows={kind === "solution" ? 5 : 4}
                      value={answerText}
                      onChange={(e) => {
                        setAnswerText(e.target.value);
                        setResult(null);
                        setError("");
                      }}
                      placeholder={answerPlaceholder}
                      className="w-full rounded-xl border border-[#E1EAF6] bg-white px-3 py-2.5 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]"
                    />
                  </label>
                )
              ) : (
                <div className="space-y-3">
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#B9CFEA] bg-[#F7FAFE] px-4 py-5 text-center transition-colors hover:border-[#3E72BE]">
                    <Upload size={18} className="text-[#3E72BE]" />
                    <span className="text-sm text-[#335FA3]">
                      {file ? "更换作答图片" : "点击上传作答图片"}
                    </span>
                    <span className="text-xs text-[#5B7496]">
                      支持 JPG / PNG，上传后会自动识别为文本，可手动修正
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
                    />
                  </label>

                  {preview && (
                    <img
                      src={preview}
                      alt="作答图片预览"
                      className="mx-auto max-h-56 rounded-xl border border-[#E1EAF6] object-contain"
                    />
                  )}

                  {recognizing && (
                    <p className="flex items-center gap-2 text-sm text-[#335FA3]">
                      <Loader2 size={14} className="animate-spin" /> 正在识别作答图片…
                    </p>
                  )}

                  {file && !recognizing && (
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-[#335FA3]">
                        识别结果（可修改后提交）
                        {hasOptions && "，选择题请填写选项字母（如 B）"}
                      </span>
                      <textarea
                        rows={4}
                        value={extractedText}
                        onChange={(e) => {
                          setExtractedText(e.target.value);
                          setResult(null);
                          setError("");
                        }}
                        placeholder={
                          hasOptions
                            ? "图片识别出的选项字母会显示在这里，也可以直接手动输入。"
                            : "图片识别出的作答文本会显示在这里，你也可以直接手动输入。"
                        }
                        className="w-full rounded-xl border border-[#E1EAF6] bg-white px-3 py-2.5 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]"
                      />
                    </label>
                  )}
                </div>
              )}

              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="cursor-pointer rounded-xl border border-[#E1EAF6] bg-white px-4 py-2 text-sm text-[#5B7496] hover:bg-[#F7FAFE]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting || (mode === "image" && recognizing)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border-none bg-[#3E72BE] px-5 py-2 text-sm font-medium text-white hover:bg-[#335FA3] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {submitting ? "批改中…" : result && !result.correct ? "重新检查" : "提交检查"}
                </button>
              </div>
            </form>
          )}

          {result?.correct && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-xl border-none bg-[#2E7D5B] px-5 py-2 text-sm font-medium text-white hover:bg-[#246B4C]"
              >
                完成
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
