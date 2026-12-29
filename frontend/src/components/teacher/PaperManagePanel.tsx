"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import * as questionApi from "@/lib/api/question";
import type { PaperItem, PaperOut } from "@/lib/api/question";
import * as classroomApi from "@/lib/api/classroom";
import type { SchoolClass } from "@/lib/api/classroom";
import MathText from "@/components/common/MathText";
import StructureCheckCard from "@/components/teacher/StructureCheckCard";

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

export default function PaperManagePanel({ focusPaperId }: { focusPaperId?: string | null }) {
  const [papers, setPapers] = useState<PaperOut[]>([]);
  const [selected, setSelected] = useState<PaperOut | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const selectedIdRef = useRef<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [deadlineInput, setDeadlineInput] = useState("");
  const [classLoading, setClassLoading] = useState(false);
  const [spotCheckItems, setSpotCheckItems] = useState<PaperItem[] | null>(null);
  const [spotPendingCount, setSpotPendingCount] = useState(0);

  const loadPapers = useCallback(async (preferId?: string | null) => {
    setLoading(true);
    try {
      const res = await questionApi.listPapers(50);
      setPapers(res.items);
      const target = preferId ?? selectedIdRef.current;
      const found = res.items.find((p) => p.id === target) ?? res.items[0] ?? null;
      selectedIdRef.current = found?.id ?? null;
      setSelected(found);
      setEditTitle(found?.title ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载试卷失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPapers(focusPaperId);
  }, [focusPaperId, loadPapers]);

  function selectPaper(paper: PaperOut) {
    selectedIdRef.current = paper.id;
    setSelected(paper);
    setEditTitle(paper.title);
    setError("");
    setMessage("");
  }

  function applyPaper(updated: PaperOut) {
    setSelected(updated);
    selectedIdRef.current = updated.id;
    setPapers((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  async function refreshPaper(paperId: string) {
    const fresh = await questionApi.getPaper(paperId);
    applyPaper(fresh);
  }

  async function runAction(action: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      if (successMsg) setMessage(successMsg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  function handleApprove(questionId: string) {
    if (!selected) return;
    void runAction(async () => {
      await questionApi.reviewQuestion(questionId, "approve");
      await refreshPaper(selected.id);
    }, "已通过审核");
  }

  function handleDiscard(questionId: string) {
    if (!selected) return;
    void runAction(async () => {
      await questionApi.reviewQuestion(questionId, "reject");
      const updated = await questionApi.removePaperItem(selected.id, questionId);
      applyPaper(updated);
    }, "已弃用并从试卷移除");
  }

  function handleLlmReview() {
    if (!selected) return;
    const paperId = selected.id;
    setBusy(true);
    setError("");
    setMessage("");
    void (async () => {
      try {
        const res = await questionApi.llmReviewPaper(paperId);
        await refreshPaper(paperId);
        const parts = [`共审核 ${res.reviewed} 题`];
        if (res.ok > 0) parts.push(`${res.ok} 题通过（已自动放行）`);
        if (res.needs_review > 0) parts.push(`${res.needs_review} 题被标记存疑`);
        if (res.failed > 0) parts.push(`${res.failed} 题审核失败需人工复核`);
        setMessage(`大模型一审完成：${parts.join("，")}。可继续「人工抽检」确认质量。`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "大模型审核失败");
      } finally {
        setBusy(false);
      }
    })();
  }

  async function openSpotCheck() {
    if (!selected) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await questionApi.getSpotCheckSample(selected.id, 3);
      setSpotPendingCount(res.pending_count);
      setSpotCheckItems(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "获取抽检样本失败");
    } finally {
      setBusy(false);
    }
  }

  function confirmSpotCheck(passed: boolean) {
    if (!selected) return;
    const paperId = selected.id;
    setBusy(true);
    setError("");
    setMessage("");
    void (async () => {
      try {
        const res = await questionApi.applySpotCheck(paperId, passed);
        setSpotCheckItems(null);
        await refreshPaper(paperId);
        setMessage(
          passed
            ? `抽检通过，已批量放行 ${res.approved} 道待审核题`
            : "抽检未通过，请对下方待审核题逐题人工审核",
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "操作失败");
      } finally {
        setBusy(false);
      }
    })();
  }

  function toLocalInput(iso?: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  async function openPublishDialog() {
    if (!selected) return;
    setSelectedClassIds(selected.assigned_classes?.map((c) => c.class_id) ?? []);
    setDeadlineInput(toLocalInput(selected.deadline));
    setPublishOpen(true);
    setClassLoading(true);
    try {
      const list = await classroomApi.listClasses();
      setClasses(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载班级失败");
      setClasses([]);
    } finally {
      setClassLoading(false);
    }
  }

  function toggleClass(classId: string) {
    setSelectedClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  }

  function confirmPublish() {
    if (!selected) return;
    const count = selectedClassIds.length;
    const deadline = deadlineInput ? new Date(deadlineInput).toISOString() : null;
    void runAction(async () => {
      const updated = await questionApi.publishPaper(selected.id, selectedClassIds, deadline);
      applyPaper(updated);
      setPublishOpen(false);
    }, count > 0 ? `试卷已发布到 ${count} 个班级` : "试卷已发布（未指定班级，学生端不可见）");
  }

  function handleRename() {
    if (!selected) return;
    const nextTitle = editTitle.trim();
    if (!nextTitle) {
      setError("试卷标题不能为空");
      return;
    }
    void runAction(async () => {
      const updated = await questionApi.updatePaper(selected.id, { title: nextTitle });
      applyPaper(updated);
    }, "已重命名");
  }

  function handleDelete() {
    if (!selected) return;
    const targetId = selected.id;
    const targetTitle = selected.title;
    if (!window.confirm(`确定删除试卷「${targetTitle}」吗？该操作不可恢复。`)) return;
    void runAction(async () => {
      await questionApi.deletePaper(targetId);
      selectedIdRef.current = null;
      await loadPapers(null);
    }, "试卷已删除");
  }

  function handleExport() {
    if (!selected) return;
    void runAction(async () => {
      const { filename, content } = await questionApi.exportPaper(selected.id);
      const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }, "已导出 Markdown");
  }

  function handleExportDocx() {
    if (!selected) return;
    void runAction(async () => {
      const { filename, blob } = await questionApi.exportPaperDocx(selected.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }, "已导出 Word 文档");
  }

  const fillReport = selected?.structure?.fill_report ?? [];
  const shortfalls = fillReport.filter((r) => r.missing > 0);
  const structureCheck = selected?.structure?.structure_check;

  function handleStructureCheck() {
    if (!selected) return;
    const paperId = selected.id;
    void runAction(async () => {
      const updated = await questionApi.checkPaperStructure(paperId, true);
      applyPaper(updated);
      const check = updated.structure?.structure_check;
      if (check) {
        const adjusted = (check.repaired ?? 0) > 0 ? `，已自动补题/换题 ${check.repaired} 处` : "";
        setMessage(
          check.passed
            ? `结构校验通过${adjusted}`
            : `结构校验仍有 ${check.issues.length} 项待优化${adjusted}，请查看校验明细`,
        );
      }
    });
  }
  const pendingCount = selected?.items.filter((item) => item.review_status !== "approved").length ?? 0;
  const unreviewedAiCount =
    selected?.items.filter(
      (item) => item.source === "ai_generated" && !item.llm_review_status,
    ).length ?? 0;

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl bg-[#e8f5f1] px-4 py-3 text-sm text-[#25584B]">{message}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#25584B]">试卷列表（{papers.length}）</h2>
            <button
              type="button"
              className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
              onClick={() => void loadPapers(selectedIdRef.current)}
            >
              刷新
            </button>
          </div>
          {loading ? (
            <p className="text-sm text-[#7A9A92]">加载中…</p>
          ) : papers.length === 0 ? (
            <p className="text-sm text-[#7A9A92]">暂无试卷，请先在「组卷」中生成。</p>
          ) : (
            <ul className="space-y-2">
              {papers.map((paper) => (
                <li key={paper.id}>
                  <button
                    type="button"
                    onClick={() => selectPaper(paper)}
                    className={`w-full rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
                      selected?.id === paper.id
                        ? "border-[#5a9e8e] bg-[#e8f5f1]"
                        : "border-[#eef4f1] hover:bg-[#f5f7f3]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[#25584B]">{paper.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          paper.status === "published"
                            ? "bg-[#e8f5f1] text-[#4a8e7e]"
                            : "bg-[#f5f7f3] text-[#7A9A92]"
                        }`}
                      >
                        {paper.status === "published" ? "已发布" : "草稿"}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#7A9A92]">
                      {paper.items.length} 题 · {paper.total_score} 分
                      {paper.scene ? ` · ${paper.scene}` : ""}
                      {paper.created_at ? ` · ${formatTime(paper.created_at)}` : ""}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-[#25584B]">试卷详情</h2>
          {selected ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="min-w-[200px] flex-1 rounded-xl border border-[#d9e5e0] px-3 py-1.5 text-sm outline-none focus:border-[#5a9e8e]"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-60"
                  onClick={handleRename}
                >
                  保存名称
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || pendingCount > 0}
                  className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-50"
                  onClick={() => void openPublishDialog()}
                  title={pendingCount > 0 ? "存在待审核 AI 题，请先审核" : undefined}
                >
                  {selected.status === "published" ? "调整发放班级" : "发布试卷"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1] disabled:opacity-60"
                  onClick={handleExportDocx}
                >
                  导出 Word
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-60"
                  onClick={handleExport}
                >
                  导出 Markdown
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-lg border border-[#f0c4b8] px-3 py-1.5 text-xs text-[#C0563E] hover:bg-[#FDE8E0] disabled:opacity-60"
                  onClick={handleDelete}
                >
                  删除试卷
                </button>
              </div>

              <div className="flex flex-wrap gap-3 text-xs text-[#7A9A92]">
                <span>{selected.items.length} 题</span>
                <span>{selected.total_score} 分</span>
                {selected.scene && <span>{selected.scene}</span>}
                {selected.deadline && (
                  <span>
                    截止：{new Date(selected.deadline).toLocaleString("zh-CN", { hour12: false })}
                  </span>
                )}
                {pendingCount > 0 && (
                  <span className="text-[#C0563E]">含 {pendingCount} 道待审核 AI 题</span>
                )}
              </div>

              {selected.items.some((i) => i.source === "ai_generated") && (
                <div className="rounded-xl border border-[#eef4f1] bg-[#fbfdfc] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-[#3A6B5E]">
                      题目质检（大模型一审 → 人工抽检）：
                    </span>
                    {unreviewedAiCount > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1] disabled:opacity-60"
                        onClick={handleLlmReview}
                      >
                        ① 大模型一审（{unreviewedAiCount} 题）
                      </button>
                    )}
                    {pendingCount > 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1] disabled:opacity-60"
                        onClick={() => void openSpotCheck()}
                      >
                        ② 人工抽检（抽 3 题核验）
                      </button>
                    )}
                    {pendingCount === 0 && (
                      <span className="text-xs text-[#4a8e7e]">全部题目已通过审核</span>
                    )}
                  </div>
                </div>
              )}

              {selected.status === "published" && (
                <div className="rounded-xl bg-[#f5f7f3] px-3 py-2 text-xs text-[#3A6B5E]">
                  {selected.assigned_classes && selected.assigned_classes.length > 0
                    ? `已发放班级：${selected.assigned_classes.map((c) => c.class_name).join("、")}`
                    : "尚未发放给任何班级，学生端不可见"}
                </div>
              )}

              {shortfalls.length > 0 && (
                <div className="rounded-xl bg-[#FFF3E0] px-3 py-2 text-xs text-[#B26A00]">
                  细目表缺口：
                  {shortfalls
                    .map((r) => `${r.point_code} ${r.difficulty} ${r.question_type} 缺 ${r.missing} 题`)
                    .join("；")}
                </div>
              )}

              {structureCheck ? (
                <StructureCheckCard
                  check={structureCheck}
                  actionLabel="重新校验并修复"
                  onAction={handleStructureCheck}
                  busy={busy}
                />
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  className="self-start rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1] disabled:opacity-60"
                  onClick={handleStructureCheck}
                >
                  校验试卷结构
                </button>
              )}

              <ol className="space-y-3">
                {selected.items.map((item) => {
                  const isPending = item.review_status !== "approved";
                  return (
                    <li
                      key={`${item.question_id}-${item.order_index}`}
                      className={`rounded-xl border p-3 ${
                        isPending ? "border-[#f0c4b8] bg-[#fffaf8]" : "border-[#eef4f1]"
                      }`}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-[#7A9A92]">
                        <span>第 {item.order_index} 题</span>
                        <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">
                          {item.question_type}
                        </span>
                        <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{item.difficulty}</span>
                        <span>{item.score} 分</span>
                        {item.point_code && <span>{item.point_code}</span>}
                        {item.source === "ai_generated" && (
                          <span className="rounded-full bg-[#FFF3E0] px-2 py-0.5 text-[#B26A00]">
                            AI 生成
                          </span>
                        )}
                        {item.llm_review_status === "ok" && (
                          <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">
                            大模型通过
                          </span>
                        )}
                        {item.llm_review_status === "needs_review" && (
                          <span className="rounded-full bg-[#FFF3E0] px-2 py-0.5 text-[#B26A00]">
                            大模型标记
                          </span>
                        )}
                        {item.llm_review_status === "failed" && (
                          <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5 text-[#7A9A92]">
                            待复核
                          </span>
                        )}
                        {isPending && (
                          <span className="rounded-full bg-[#FDE8E0] px-2 py-0.5 text-[#C0563E]">
                            {item.review_status === "rejected" ? "已弃用" : "待审核"}
                          </span>
                        )}
                      </div>
                      <MathText
                        className="whitespace-pre-wrap text-sm text-[#25584B]"
                        text={item.stem}
                      />
                      {item.llm_review_comment && (
                        <p className="mt-1 text-xs text-[#B26A00]">
                          大模型审核意见：{item.llm_review_comment}
                        </p>
                      )}
                      {isPending && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg bg-[#5a9e8e] px-3 py-1 text-xs font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
                            onClick={() => handleApprove(item.question_id)}
                          >
                            通过
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            className="rounded-lg border border-[#d9e5e0] px-3 py-1 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-60"
                            onClick={() => handleDiscard(item.question_id)}
                          >
                            弃用
                          </button>
                        </div>
                      )}
                      {(item.answer || item.solution) && (
                        <details className="mt-2 text-xs text-[#7A9A92]">
                          <summary className="cursor-pointer select-none">查看答案与解析</summary>
                          {item.answer && (
                            <p className="mt-1 text-[#3A6B5E]">
                              答案：<MathText text={item.answer} />
                            </p>
                          )}
                          {item.solution && (
                            <MathText
                              className="mt-1 block whitespace-pre-wrap text-[#3A6B5E]"
                              text={item.solution}
                            />
                          )}
                        </details>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <p className="text-sm text-[#7A9A92]">选择左侧试卷查看详情。</p>
          )}
        </section>
      </div>

      {publishOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-lg">
            <h3 className="text-base font-semibold text-[#25584B]">发布试卷并选择接收班级</h3>
            <p className="mt-1 text-xs text-[#7A9A92]">
              「{selected.title}」发布后，所选班级的学生可在「我的试卷」中查看。
            </p>
            <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
              {classLoading ? (
                <p className="text-sm text-[#7A9A92]">加载班级中…</p>
              ) : classes.length === 0 ? (
                <p className="rounded-xl bg-[#FFF3E0] px-3 py-2 text-xs text-[#B26A00]">
                  还没有班级，请先创建班级并添加学生成员；也可以不选班级直接发布，但学生端不会显示。
                </p>
              ) : (
                classes.map((cls) => (
                  <label
                    key={cls.id}
                    className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#eef4f1] px-3 py-2 text-sm text-[#25584B] hover:bg-[#f5f7f3]"
                  >
                    <input
                      type="checkbox"
                      checked={selectedClassIds.includes(cls.id)}
                      onChange={() => toggleClass(cls.id)}
                    />
                    <span>{cls.name}</span>
                    {cls.description && (
                      <span className="text-xs text-[#7A9A92]">{cls.description}</span>
                    )}
                  </label>
                ))
              )}
            </div>
            <div className="mt-4">
              <label className="block text-sm font-medium text-[#3A6B5E]">
                作答截止时间（可选）
              </label>
              <input
                type="datetime-local"
                className="mt-1 w-full rounded-lg border border-[#d9e5e0] bg-white px-3 py-2 text-sm text-[#25584B] outline-none"
                value={deadlineInput}
                onChange={(e) => setDeadlineInput(e.target.value)}
              />
              <p className="mt-1 text-xs text-[#7A9A92]">
                留空 = 不限时间；填写后，超过该时间学生端将看不到这张试卷。
              </p>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-60"
                onClick={() => setPublishOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
                onClick={confirmPublish}
              >
                确认发布
              </button>
            </div>
          </div>
        </div>
      )}

      {spotCheckItems && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-lg">
            <h3 className="text-base font-semibold text-[#25584B]">
              人工抽检（抽到 {spotCheckItems.length} 题）
            </h3>
            <p className="mt-1 text-xs text-[#7A9A92]">
              请核验以下抽样题的答案与解析是否正确。确认无误后，其余 {spotPendingCount}{" "}
              道待审核题将批量放行，无需逐题检查。
            </p>
            <ol className="mt-4 space-y-3">
              {spotCheckItems.map((item, idx) => (
                <li key={item.question_id} className="rounded-xl border border-[#eef4f1] p-3">
                  <div className="mb-1 flex flex-wrap gap-2 text-xs text-[#7A9A92]">
                    <span className="font-medium text-[#25584B]">样本 {idx + 1}</span>
                    <span>{item.question_type}</span>
                    <span>{item.difficulty}</span>
                    {item.llm_review_status === "needs_review" && (
                      <span className="text-[#B26A00]">大模型标记</span>
                    )}
                  </div>
                  {item.llm_review_comment && (
                    <p className="mb-1 text-xs text-[#B26A00]">
                      大模型意见：{item.llm_review_comment}
                    </p>
                  )}
                  <MathText
                    className="whitespace-pre-wrap text-sm text-[#25584B]"
                    text={item.stem ?? ""}
                  />
                  {item.answer && (
                    <p className="mt-2 text-xs text-[#3A6B5E]">
                      答案：<MathText text={item.answer} />
                    </p>
                  )}
                  {item.solution && (
                    <MathText
                      className="mt-1 block whitespace-pre-wrap text-xs text-[#7A9A92]"
                      text={item.solution}
                    />
                  )}
                </li>
              ))}
            </ol>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-60"
                onClick={() => setSpotCheckItems(null)}
              >
                关闭
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded-lg border border-[#f0c4b8] px-3 py-1.5 text-xs text-[#C0563E] hover:bg-[#FDE8E0] disabled:opacity-60"
                onClick={() => confirmSpotCheck(false)}
              >
                抽检不通过，逐题审核
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
                onClick={() => confirmSpotCheck(true)}
              >
                抽检通过，批量放行
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
