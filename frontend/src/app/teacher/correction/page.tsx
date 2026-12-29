"use client";

import { useCallback, useEffect, useState } from "react";

import * as classroomApi from "@/lib/api/classroom";
import type { SchoolClass } from "@/lib/api/classroom";
import * as correctionApi from "@/lib/api/correction";
import type { DiagnoseResponse, RecognizeResponse } from "@/lib/api/correction";
import * as gradingApi from "@/lib/api/grading";
import type {
  AssignmentStats,
  GradingAssignment,
  GradingItem,
  GradingSubmission,
  GradingSubmissionDetail,
} from "@/lib/api/grading";
import MathText from "@/components/common/MathText";

const ERROR_TYPES = ["E1", "E2", "E3", "E4", "E5", "E6", "E7"];
const ERROR_TYPE_LABEL: Record<string, string> = {
  E1: "概念偏差",
  E2: "公式误用",
  E3: "运算失误",
  E4: "逻辑漏洞",
  E5: "审题遗漏",
  E6: "方法选错",
  E7: "书写规范",
};
const SUB_STATUS_LABEL: Record<string, string> = {
  submitted: "待批改",
  grading: "批改中",
  graded: "待审核",
  published: "已发布",
};

function formatTime(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function TeacherCorrectionPage() {
  const [tab, setTab] = useState<"homework" | "diagnose">("homework");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">批改诊断</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          作业批改闭环：选班级 → 选作业 → 抽样审核/人工批改 → 发布结果；也可使用单图诊断工具。
        </p>
      </div>

      <div className="flex gap-2 border-b border-[#e6ede8]">
        {(
          [
            ["homework", "作业批改"],
            ["diagnose", "单图诊断"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              tab === key
                ? "border-[#5a9e8e] text-[#25584B]"
                : "border-transparent text-[#7A9A92] hover:text-[#3A6B5E]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "homework" ? <HomeworkGradingTab /> : <SingleDiagnoseTab />}
    </div>
  );
}

// ===========================================================================
// Tab 1：作业批改
// ===========================================================================

function HomeworkGradingTab() {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [classId, setClassId] = useState("");
  const [assignments, setAssignments] = useState<GradingAssignment[]>([]);
  const [paperId, setPaperId] = useState("");
  const [submissions, setSubmissions] = useState<GradingSubmission[]>([]);
  const [submissionId, setSubmissionId] = useState("");
  const [detail, setDetail] = useState<GradingSubmissionDetail | null>(null);
  const [stats, setStats] = useState<AssignmentStats | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const list = await classroomApi.listClasses();
        setClasses(list);
        if (list.length > 0) setClassId((prev) => prev || list[0].id);
      } catch (e) {
        setError(e instanceof Error ? e.message : "加载班级失败");
      }
    })();
  }, []);

  const loadAssignments = useCallback(async (cid: string) => {
    if (!cid) return;
    setError("");
    try {
      const list = await gradingApi.listGradingAssignments(cid);
      setAssignments(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载作业失败");
    }
  }, []);

  useEffect(() => {
    if (!classId) return;
    setPaperId("");
    setSubmissions([]);
    setSubmissionId("");
    setDetail(null);
    setStats(null);
    setShowStats(false);
    void loadAssignments(classId);
  }, [classId, loadAssignments]);

  const loadSubmissions = useCallback(async (pid: string) => {
    if (!pid) return;
    setError("");
    try {
      const list = await gradingApi.listGradingSubmissions(pid);
      setSubmissions(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载提交列表失败");
    }
  }, []);

  useEffect(() => {
    if (!paperId) return;
    setSubmissionId("");
    setDetail(null);
    setStats(null);
    setShowStats(false);
    void loadSubmissions(paperId);
  }, [paperId, loadSubmissions]);

  const loadDetail = useCallback(async (sid: string) => {
    if (!sid) return;
    setError("");
    try {
      const d = await gradingApi.getGradingSubmission(sid);
      setDetail(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载批改详情失败");
    }
  }, []);

  useEffect(() => {
    if (submissionId) void loadDetail(submissionId);
  }, [submissionId, loadDetail]);

  async function handleSamplingRatio(pid: string, ratio: number | null) {
    if (!classId) return;
    setError("");
    try {
      await gradingApi.setSamplingRatio(pid, classId, ratio);
      setNotice("抽样比例已更新（对之后提交的批改生效）");
      await loadAssignments(classId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "更新抽样比例失败");
    }
  }

  const selectedAssignment = assignments.find((a) => a.paper_id === paperId);
  const allSamplingDone = submissions.length > 0 && submissions.every((s) => s.sampling_done);

  async function handlePublish() {
    if (!paperId) return;
    if (!window.confirm("确认发布结果？发布后学生可查看逐题得分与反馈，低分错题将自动进入错题本。")) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await gradingApi.publishAssignment(paperId);
      setNotice(`已发布 ${res.published} 份提交结果`);
      await loadSubmissions(paperId);
      await loadAssignments(classId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "发布失败");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegrade(sid: string) {
    setBusy(true);
    setError("");
    try {
      await gradingApi.regradeSubmission(sid);
      setNotice("已重新提交批改任务");
      await loadSubmissions(paperId);
      if (submissionId === sid) await loadDetail(sid);
    } catch (e) {
      setError(e instanceof Error ? e.message : "重跑批改失败");
    } finally {
      setBusy(false);
    }
  }

  async function toggleStats() {
    if (!paperId) return;
    if (showStats) {
      setShowStats(false);
      return;
    }
    try {
      const s = await gradingApi.getAssignmentStats(paperId);
      setStats(s);
      setShowStats(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载统计失败");
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-3 text-sm text-[#C0563E]">
          {error}
        </p>
      )}
      {notice && <p className="rounded-xl bg-[#e8f5f1] px-4 py-3 text-sm text-[#3A6B5E]">{notice}</p>}

      {/* 选择班级 + 作业 */}
      <section className="rounded-2xl border border-[#e6ede8] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-4">
          <label>
            <span className="mb-1 block text-xs font-medium text-[#3A6B5E]">班级</span>
            <select
              className="min-w-[180px] rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
            >
              {classes.length === 0 && <option value="">暂无班级</option>}
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="text-xs text-[#7A9A92]">
            共 {assignments.length} 份已发放作业
            {selectedAssignment
              ? ` · 提交 ${selectedAssignment.n_submissions}/${selectedAssignment.n_members}`
              : ""}
          </div>
        </div>

        {assignments.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#eef4f1] text-xs text-[#7A9A92]">
                  <th className="py-2 pr-3">作业</th>
                  <th className="py-2 pr-3">提交率</th>
                  <th className="py-2 pr-3">抽样审核进度</th>
                  <th className="py-2 pr-3">抽样比例</th>
                  <th className="py-2 pr-3">均分</th>
                  <th className="py-2 pr-3">截止</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr
                    key={a.paper_id}
                    onClick={() => setPaperId(a.paper_id)}
                    className={`cursor-pointer border-b border-[#f5f7f3] ${
                      paperId === a.paper_id ? "bg-[#e8f5f1]" : "hover:bg-[#f5f7f3]"
                    }`}
                  >
                    <td className="py-2 pr-3 font-medium text-[#25584B]">{a.title}</td>
                    <td className="py-2 pr-3 text-[#3A6B5E]">
                      {a.n_submissions}/{a.n_members}（{Math.round(a.submission_rate * 100)}%）
                    </td>
                    <td className="py-2 pr-3 text-[#3A6B5E]">
                      {a.n_sampling_done}/{a.n_submissions} · 已发布 {a.n_published}
                    </td>
                    <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                      <select
                        className="rounded-lg border border-[#d9e5e0] bg-white px-2 py-1 text-xs text-[#3A6B5E]"
                        value={a.sampling_ratio != null ? String(a.sampling_ratio) : ""}
                        onChange={(e) =>
                          void handleSamplingRatio(
                            a.paper_id,
                            e.target.value === "" ? null : Number(e.target.value),
                          )
                        }
                        title="该作业的抽样审核比例（对之后提交的批改生效）"
                      >
                        <option value="">
                          默认（{Math.round((a.effective_sampling_ratio ?? 0.2) * 100)}%）
                        </option>
                        {[0.1, 0.2, 0.3, 0.5, 1].map((r) => (
                          <option key={r} value={r}>
                            {Math.round(r * 100)}%
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-3 text-[#3A6B5E]">
                      {a.avg_score != null ? a.avg_score.toFixed(1) : "—"}
                    </td>
                    <td className="py-2 pr-3 text-[#7A9A92]">{formatTime(a.deadline) || "不限"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {paperId && (
        <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
          {/* 提交列表 */}
          <section className="rounded-2xl border border-[#e6ede8] bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#25584B]">
                学生提交（{submissions.length}）
              </h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void toggleStats()}
                  className="rounded-lg border border-[#d9e5e0] px-2 py-1 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                >
                  {showStats ? "收起统计" : "作业统计"}
                </button>
                <button
                  type="button"
                  disabled={busy || !allSamplingDone}
                  title={
                    allSamplingDone
                      ? "发布后学生可见结果"
                      : submissions.length === 0
                        ? "暂无提交"
                        : "需全部提交完成抽样审核/人工批改后才可发布"
                  }
                  onClick={() => void handlePublish()}
                  className="rounded-lg bg-[#5a9e8e] px-3 py-1 text-xs text-white hover:bg-[#4a8e7e] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  发布结果
                </button>
              </div>
            </div>
            {submissions.length === 0 ? (
              <p className="text-sm text-[#7A9A92]">该作业暂无学生提交。</p>
            ) : (
              <ul className="space-y-2">
                {submissions.map((s) => (
                  <li key={s.submission_id}>
                    <button
                      type="button"
                      onClick={() => setSubmissionId(s.submission_id)}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left text-sm ${
                        submissionId === s.submission_id
                          ? "border-[#5a9e8e] bg-[#e8f5f1]"
                          : "border-[#eef4f1] hover:bg-[#f5f7f3]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#25584B]">{s.student_name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${
                            s.status === "published"
                              ? "bg-[#e8f5f1] text-[#3A6B5E]"
                              : "bg-[#FFF4E0] text-[#B26A00]"
                          }`}
                        >
                          {SUB_STATUS_LABEL[s.status] ?? s.status}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2 text-xs text-[#7A9A92]">
                        <span>总分 {s.total_score != null ? s.total_score.toFixed(1) : "—"}</span>
                        <span>
                          审核 {s.n_reviewed}/{s.n_sampled}
                          {s.n_pending_manual > 0 ? ` · 待人工 ${s.n_pending_manual}` : ""}
                        </span>
                        {s.sampling_done && <span className="text-[#3A6B5E]">✓ 已审完</span>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {submissions.length > 0 && !allSamplingDone && (
              <p className="mt-3 text-xs text-[#B26A00]">
                还有提交未完成抽样审核/人工批改，完成后才能发布。
              </p>
            )}
          </section>

          {/* 详情 */}
          <section className="rounded-2xl border border-[#e6ede8] bg-white p-4 shadow-sm">
            {showStats && stats ? (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-[#25584B]">作业统计 · {stats.paper_title}</h2>
                <div className="grid gap-3 sm:grid-cols-4">
                  <StatCard label="提交率" value={`${Math.round(stats.submission_rate * 100)}%`} />
                  <StatCard
                    label="平均分"
                    value={stats.score_stats.avg != null ? stats.score_stats.avg.toFixed(1) : "—"}
                  />
                  <StatCard
                    label="最高 / 最低"
                    value={`${stats.score_stats.max ?? "—"} / ${stats.score_stats.min ?? "—"}`}
                  />
                  <StatCard label="提交数" value={`${stats.n_submissions}/${stats.n_members}`} />
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-medium text-[#3A6B5E]">薄弱考点（得分率升序）</h3>
                  {stats.weak_points.length === 0 ? (
                    <p className="text-sm text-[#7A9A92]">暂无数据</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {stats.weak_points.slice(0, 10).map((w) => (
                        <li key={w.point_code} className="flex items-center justify-between">
                          <span className="text-[#25584B]">{w.point_code}</span>
                          <span className="text-[#B26A00]">
                            得分率 {Math.round(w.score_rate * 100)}%（{w.question_count} 题）
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-medium text-[#3A6B5E]">错误类型分布</h3>
                  {Object.keys(stats.error_type_distribution).length === 0 ? (
                    <p className="text-sm text-[#7A9A92]">暂无数据</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 text-xs">
                      {Object.entries(stats.error_type_distribution).map(([k, v]) => (
                        <span key={k} className="rounded-full bg-[#f5f7f3] px-3 py-1 text-[#3A6B5E]">
                          {k} {ERROR_TYPE_LABEL[k] ?? ""}：{v}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : detail ? (
              <SubmissionDetailPanel
                detail={detail}
                busy={busy}
                onReload={async () => {
                  await loadDetail(detail.submission_id);
                  await loadSubmissions(paperId);
                  await loadAssignments(classId);
                }}
                onRegrade={() => void handleRegrade(detail.submission_id)}
                setError={setError}
                setNotice={setNotice}
                setBusy={setBusy}
              />
            ) : (
              <p className="text-sm text-[#7A9A92]">选择左侧学生查看逐题批改详情。</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#eef4f1] p-3">
      <div className="text-xs text-[#7A9A92]">{label}</div>
      <div className="mt-1 text-lg font-semibold text-[#25584B]">{value}</div>
    </div>
  );
}

function SubmissionDetailPanel({
  detail,
  busy,
  onReload,
  onRegrade,
  setError,
  setNotice,
  setBusy,
}: {
  detail: GradingSubmissionDetail;
  busy: boolean;
  onReload: () => Promise<void>;
  onRegrade: () => void;
  setError: (s: string) => void;
  setNotice: (s: string) => void;
  setBusy: (b: boolean) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#25584B]">
            {detail.student_name} · 逐题批改
          </h2>
          <div className="mt-1 text-xs text-[#7A9A92]">
            总分 {detail.total_score != null ? detail.total_score.toFixed(1) : "—"} · 状态{" "}
            {SUB_STATUS_LABEL[detail.status] ?? detail.status}
            {detail.sampling_done ? " · 抽样审核已完成" : " · 尚有未完成审核"}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onRegrade}
          className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-50"
        >
          重新批改
        </button>
      </div>

      <ol className="space-y-3">
        {detail.items.map((item) => (
          <GradeItemCard
            key={item.grade_id}
            item={item}
            submissionId={detail.submission_id}
            busy={busy}
            onSaved={onReload}
            setError={setError}
            setNotice={setNotice}
            setBusy={setBusy}
          />
        ))}
      </ol>
    </div>
  );
}

function GradeItemCard({
  item,
  submissionId,
  busy,
  onSaved,
  setError,
  setNotice,
  setBusy,
}: {
  item: GradingItem;
  submissionId: string;
  busy: boolean;
  onSaved: () => Promise<void>;
  setError: (s: string) => void;
  setNotice: (s: string) => void;
  setBusy: (b: boolean) => void;
}) {
  const [score, setScore] = useState<string>(
    item.teacher_score != null ? String(item.teacher_score) : item.ai_score != null ? String(item.ai_score) : "",
  );
  const [comment, setComment] = useState(item.teacher_comment ?? "");
  const [errorType, setErrorType] = useState(item.error_type ?? "");

  const needManual = item.grade_status === "pending_manual";
  const needSampledReview = item.sampled && !needManual;
  const reviewed = item.teacher_review === "approved" || item.teacher_review === "rejected";

  async function save(action?: "approve" | "reject") {
    setError("");
    setNotice("");
    const num = score.trim() === "" ? undefined : Number(score);
    if (num != null && (Number.isNaN(num) || num < 0 || num > item.full_score)) {
      setError(`分数须在 0~${item.full_score} 之间`);
      return;
    }
    if (action === "reject" && num == null) {
      setError("驳回改分必须填写教师分数");
      return;
    }
    if (needManual && num == null) {
      setError("待人工批改题必须填写分数");
      return;
    }
    setBusy(true);
    try {
      await gradingApi.reviewSubmission(submissionId, [
        {
          question_id: item.question_id,
          action,
          teacher_score: num,
          teacher_comment: comment || undefined,
          error_type: errorType || undefined,
        },
      ]);
      setNotice(`第 ${item.order_index} 题审核已保存`);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className={`rounded-xl border p-4 ${
        needManual
          ? "border-[#f3c9bd] bg-[#fff8f5]"
          : item.sampled && !reviewed
            ? "border-[#f0dfb5] bg-[#fffcf3]"
            : "border-[#eef4f1]"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-[#25584B]">第 {item.order_index} 题</span>
        <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">{item.question_type}</span>
        {item.sampled && (
          <span className="rounded-full bg-[#FFF4E0] px-2 py-0.5 text-[#B26A00]">
            抽样审核{reviewed ? `·${item.teacher_review === "approved" ? "已确认" : "已改分"}` : "·待审"}
          </span>
        )}
        {needManual && (
          <span className="rounded-full bg-[#FDE8E0] px-2 py-0.5 text-[#C0563E]">待人工批改</span>
        )}
        {item.ai_review === "needs_review" && (
          <span className="rounded-full bg-[#FDE8E0] px-2 py-0.5 text-[#C0563E]">
            AI 复核存疑
          </span>
        )}
        {item.error_type && (
          <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5 text-[#B26A00]">
            {item.error_type} {ERROR_TYPE_LABEL[item.error_type] ?? ""}
          </span>
        )}
      </div>

      <MathText className="whitespace-pre-wrap text-sm text-[#25584B]" text={item.stem} />
      {item.options && item.options.length > 0 && (
        <div className="mt-1 space-y-0.5 text-sm text-[#3A6B5E]">
          {item.options.map((opt, idx) => (
            <p key={idx}>
              <MathText text={String(opt)} />
            </p>
          ))}
        </div>
      )}

      <div className="mt-3 grid gap-2 text-sm md:grid-cols-2">
        <div className="rounded-lg bg-[#f7faf8] p-3">
          <div className="mb-1 text-xs text-[#7A9A92]">学生答案</div>
          {item.student_answer ? (
            <MathText className="whitespace-pre-wrap text-[#25584B]" text={item.student_answer} />
          ) : (
            <span className="text-[#7A9A92]">（未作答）</span>
          )}
          {item.student_images.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {item.student_images.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={p}
                  src={`/uploads/${p}`}
                  alt="学生作答图片"
                  className="h-24 w-24 rounded-lg border border-[#e6ede8] object-cover"
                />
              ))}
            </div>
          )}
        </div>
        <div className="rounded-lg bg-[#f7faf8] p-3">
          <div className="mb-1 text-xs text-[#7A9A92]">
            AI 批改：{item.ai_score != null ? `${item.ai_score} / ${item.full_score}` : "待人工"}
          </div>
          {item.feedback && <p className="text-[#3A6B5E]">{item.feedback}</p>}
          {item.ai_review_comment && (
            <p className="mt-1 text-xs text-[#B26A00]">AI 复核意见：{item.ai_review_comment}</p>
          )}
          {item.answer && (
            <p className="mt-2 text-xs text-[#7A9A92]">
              标准答案：<MathText text={item.answer} />
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label>
          <span className="mb-1 block text-xs text-[#7A9A92]">教师分数（满分 {item.full_score}）</span>
          <input
            type="number"
            min={0}
            max={item.full_score}
            step="0.5"
            className="w-28 rounded-lg border border-[#d9e5e0] px-2 py-1.5 text-sm outline-none focus:border-[#5a9e8e]"
            value={score}
            onChange={(e) => setScore(e.target.value)}
          />
        </label>
        <label>
          <span className="mb-1 block text-xs text-[#7A9A92]">错误类型</span>
          <select
            className="rounded-lg border border-[#d9e5e0] px-2 py-1.5 text-sm outline-none focus:border-[#5a9e8e]"
            value={errorType}
            onChange={(e) => setErrorType(e.target.value)}
          >
            <option value="">无</option>
            {ERROR_TYPES.map((et) => (
              <option key={et} value={et}>
                {et} {ERROR_TYPE_LABEL[et]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[200px] flex-1">
          <span className="mb-1 block text-xs text-[#7A9A92]">教师评语（可选）</span>
          <input
            className="w-full rounded-lg border border-[#d9e5e0] px-2 py-1.5 text-sm outline-none focus:border-[#5a9e8e]"
            placeholder="评语"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
        <div className="flex gap-2">
          {needManual ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs text-white hover:bg-[#4a8e7e] disabled:opacity-50"
            >
              保存人工批改
            </button>
          ) : needSampledReview ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save("approve")}
                className="rounded-lg bg-[#5a9e8e] px-3 py-1.5 text-xs text-white hover:bg-[#4a8e7e] disabled:opacity-50"
              >
                确认通过
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save("reject")}
                className="rounded-lg border border-[#C0563E] px-3 py-1.5 text-xs text-[#C0563E] hover:bg-[#FDE8E0] disabled:opacity-50"
              >
                驳回改分
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="rounded-lg border border-[#d9e5e0] px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-50"
            >
              手动改分
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

// ===========================================================================
// Tab 2：单图诊断（原有功能保留）
// ===========================================================================

function SingleDiagnoseTab() {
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