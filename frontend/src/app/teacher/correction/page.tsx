"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
import {
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  Loader2,
  Send,
  UploadCloud,
} from "lucide-react";

import EmptyState from "@/components/common/EmptyState";
import MathText from "@/components/common/MathText";
import PageHeader from "@/components/common/PageHeader";
import StatCard from "@/components/common/StatCard";
import { AlertBar, SegmentedTabs, StatePill } from "@/components/common/ui-kit";
import { DistributionBar, GuidedEmpty, WorkflowRibbon } from "@/components/common/workspace";
import DerivationLoader from "@/components/motion/DerivationLoader";
import OcrScan from "@/components/motion/OcrScan";
import Reveal from "@/components/motion/Reveal";
import { ERROR_TYPE_LABEL } from "@/lib/constants";
import { formatTime } from "@/lib/format";

const ERROR_TYPES = ["E1", "E2", "E3", "E4", "E5", "E6", "E7"];
const SUB_STATUS_LABEL: Record<string, string> = {
  submitted: "待批改",
  grading: "批改中",
  graded: "待审核",
  published: "已发布",
};

export default function TeacherCorrectionPage() {
  const [tab, setTab] = useState<"homework" | "diagnose">("homework");

  return (
    <div className="space-y-6">
      <PageHeader
        title="批改诊断"
        description="作业批改闭环：选班级 → 选作业 → 抽样审核/人工批改 → 发布结果；也可使用单图诊断工具。"
      />

      <SegmentedTabs
        items={[
          { key: "homework", label: "作业批改" },
          { key: "diagnose", label: "单图诊断" },
        ]}
        value={tab}
        onChange={setTab}
      />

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
  const allPublished = submissions.length > 0 && submissions.every((s) => s.status === "published");
  const workflowSteps = [
    {
      label: "选择班级",
      status: classId ? ("done" as const) : ("active" as const),
    },
    {
      label: "选择作业",
      status: paperId ? ("done" as const) : classId ? ("active" as const) : ("todo" as const),
      description: "从已发放作业里选一份开始批改",
    },
    {
      label: "审核批改",
      status:
        paperId && submissions.length > 0 && allSamplingDone
          ? ("done" as const)
          : paperId
            ? ("active" as const)
            : ("todo" as const),
      description: "确认 AI 评分或人工改分，待复核清零后才能发布",
    },
    {
      label: "发布结果",
      status:
        paperId && submissions.length > 0 && allSamplingDone
          ? allPublished
            ? ("done" as const)
            : ("active" as const)
          : ("todo" as const),
      description: "发布后学生可查看逐题反馈，错题自动进入错题本",
    },
  ];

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
      {error && <AlertBar tone="error">{error}</AlertBar>}
      {notice && <AlertBar tone="info">{notice}</AlertBar>}

      <WorkflowRibbon steps={workflowSteps} ariaLabel="作业批改闭环进度" />

      {/* 选择班级 + 作业 */}
      <section className="panel p-4">
        <div className="flex flex-wrap items-end gap-4">
          <label>
            <span className="mb-1 block text-xs font-medium text-[#335FA3]">班级</span>
            <select
              className="min-w-[180px] field px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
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
          <div className="text-xs text-[#5B7496]">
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
                <tr className="border-b border-[#EDF3FA] text-xs text-[#5B7496]">
                  <th className="py-2 pr-3">作业</th>
                  <th className="py-2 pr-3">提交率</th>
                  <th className="py-2 pr-3">抽样审核进度</th>
                  <th className="py-2 pr-3">抽样比例</th>
                  <th className="py-2 pr-3 text-right">均分</th>
                  <th className="py-2 pr-3">截止</th>
                </tr>
              </thead>
              <tbody>
                {assignments.map((a) => (
                  <tr
                    key={a.paper_id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setPaperId(a.paper_id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setPaperId(a.paper_id);
                      }
                    }}
                    className={`cursor-pointer border-b border-[#F7FAFE] ${
                      paperId === a.paper_id ? "bg-[#EAF1FB]" : "hover:bg-[#F7FAFE]"
                    }`}
                  >
                    <td className="py-2 pr-3 font-medium text-[#2B527F]">{a.title}</td>
                    <td className="py-2 pr-3 text-left text-[#335FA3] tabular-nums">
                      {a.n_submissions}/{a.n_members}（{Math.round(a.submission_rate * 100)}%）
                    </td>
                    <td className="py-2 pr-3">
                      <div className="min-w-[132px]">
                        <div className="mb-1 flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-[#335FA3]">
                          <span>{a.n_sampling_done}/{a.n_submissions} 已审</span>
                          {a.n_published > 0 && (
                            <span className="inline-flex items-center gap-1 text-[#5B7496]">
                              <CheckCircle2 size={12} aria-hidden="true" />
                              已发布 {a.n_published}
                            </span>
                          )}
                        </div>
                        <DistributionBar
                          segments={[
                            { label: "已审", value: a.n_sampling_done, color: "#3E72BE" },
                            { label: "待审", value: Math.max(0, a.n_submissions - a.n_sampling_done), color: "#DCE7F5" },
                          ]}
                          showLegend={false}
                          height={5}
                          emptyText="暂无提交"
                        />
                      </div>
                    </td>
                    <td className="py-2 pr-3" onClick={(e) => e.stopPropagation()}>
                      <select
                        className="field bg-white px-2 py-1 text-xs text-[#335FA3]"
                        value={a.sampling_ratio != null ? String(a.sampling_ratio) : ""}
                        onChange={(e) =>
                          void handleSamplingRatio(
                            a.paper_id,
                            e.target.value === "" ? null : Number(e.target.value),
                          )
                        }
                        title="该作业的抽样审核比例（对之后提交的批改生效）"
                        aria-label={`${a.title} 的抽样审核比例`}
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
                    <td className="py-2 pr-3 text-right tabular-nums text-[#2B527F]">
                      {a.avg_score != null ? a.avg_score.toFixed(1) : "—"}
                    </td>
                    <td className="py-2 pr-3 text-[#5B7496]">{formatTime(a.deadline) || "不限"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {classes.length === 0 && (
        <GuidedEmpty
          icon={<ClipboardList size={20} />}
          title="先建一个班级，再开始批改"
          description="批改诊断按「班级 → 已发放作业 → 学生提交」组织。没有班级时，这里不会出现任何数据；按下面四步准备，整个闭环就跑起来了。"
          steps={[
            {
              icon: <ClipboardList size={18} />,
              title: "创建班级",
              description: "在「学情分析」里新建班级，并加入学生账号。",
            },
            {
              icon: <UploadCloud size={18} />,
              title: "发布试卷",
              description: "到「出题组卷」生成试卷，并在试卷管理里发布到班级。",
            },
            {
              icon: <FileCheck2 size={18} />,
              title: "抽样审核",
              description: "学生提交后，AI 先批改，低置信度与抽样题进入人工复核。",
            },
            {
              icon: <Send size={18} />,
              title: "发布结果",
              description: "待复核清零后发布，学生看到逐题反馈，错题自动进入错题本。",
            },
          ]}
          primary={{ label: "去学情分析创建班级", href: "/teacher/analytics" }}
          secondary={{ label: "先去出题组卷", href: "/teacher/exam" }}
        />
      )}

      {classes.length > 0 && assignments.length === 0 && (
        <GuidedEmpty
          icon={<FileCheck2 size={20} />}
          title="这个班级还没有已发放的作业"
          description="学生提交来自已发布到班级的试卷。去「出题组卷」生成并发布一份试卷后，提交和待批改列表会出现在这里。"
          steps={[
            {
              icon: <UploadCloud size={18} />,
              title: "生成试卷",
              description: "在「出题组卷」选场景与知识范围，一键生成。",
            },
            {
              icon: <Send size={18} />,
              title: "发布到班级",
              description: "在「试卷管理」审核后，选择当前班级发布。",
            },
            {
              icon: <FileCheck2 size={18} />,
              title: "学生提交",
              description: "学生在线作答或上传作业图片后，会自动进入提交列表。",
            },
          ]}
          primary={{ label: "去出题组卷", href: "/teacher/exam" }}
          tip="也可先用上方「单图诊断」临时批改一张作业"
        />
      )}

      {paperId && (
        <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
          {/* 提交列表 */}
          <section className="panel p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#2B527F]">
                学生提交（{submissions.length}）
              </h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void toggleStats()}
                  className="field px-2 py-1 text-xs text-[#335FA3] transition-colors hover:bg-[#F7FAFE]"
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
                  className="rounded-lg bg-[#3E72BE] px-3 py-1 text-xs text-white hover:bg-[#335FA3] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  发布结果
                </button>
              </div>
            </div>
            {submissions.length === 0 ? (
              <EmptyState
                title="暂无学生提交"
                description="学生提交后，这里会出现待批改列表。"
                className="py-10"
              />
            ) : (
              <Reveal selector="li" stagger={0.03}>
                <ul className="space-y-2">
                  {submissions.map((s) => (
                  <li key={s.submission_id}>
                    <button
                      type="button"
                      onClick={() => setSubmissionId(s.submission_id)}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left text-sm ${
                        submissionId === s.submission_id
                          ? "border-[#3E72BE] bg-[#EAF1FB]"
                          : "border-[#EDF3FA] hover:bg-[#F7FAFE]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#2B527F]">{s.student_name}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs ${
                            s.status === "published"
                              ? "bg-[#EAF1FB] text-[#335FA3]"
                              : "bg-[#FBF3DF] text-[#A66A12]"
                          }`}
                        >
                          {SUB_STATUS_LABEL[s.status] ?? s.status}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2 text-xs text-[#5B7496]">
                        <span>总分 {s.total_score != null ? s.total_score.toFixed(1) : "—"}</span>
                        <span>
                          审核 {s.n_reviewed}/{s.n_sampled}
                          {s.n_pending_manual > 0 ? ` · 待人工 ${s.n_pending_manual}` : ""}
                        </span>
                        {s.sampling_done && (
                          <span className="inline-flex items-center gap-1 text-[#335FA3]">
                            <CheckCircle2 size={12} aria-hidden="true" />
                            已审完
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                  ))}
                </ul>
              </Reveal>
            )}
            {submissions.length > 0 && !allSamplingDone && (
              <p className="mt-3 text-xs text-[#A66A12]">
                还有提交未完成抽样审核/人工批改，完成后才能发布。
              </p>
            )}
          </section>

          {/* 详情 */}
          <section className="panel p-4">
            {showStats && stats ? (
              <div className="space-y-4">
                <h2 className="text-base font-semibold text-[#2B527F]">作业统计 · {stats.paper_title}</h2>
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
                  <h3 className="mb-2 text-sm font-medium text-[#335FA3]">薄弱考点（得分率升序）</h3>
                  {stats.weak_points.length === 0 ? (
                    <p className="text-sm text-[#5B7496]">暂无数据</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {stats.weak_points.slice(0, 10).map((w) => (
                        <li key={w.point_code} className="flex items-center justify-between">
                          <span className="text-[#2B527F]">{w.point_code}</span>
                          <span className="text-[#A66A12]">
                            得分率 {Math.round(w.score_rate * 100)}%（{w.question_count} 题）
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-medium text-[#335FA3]">错误类型分布</h3>
                  {Object.keys(stats.error_type_distribution).length === 0 ? (
                    <p className="text-sm text-[#5B7496]">暂无数据</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 text-xs">
                      {Object.entries(stats.error_type_distribution).map(([k, v]) => (
                        <span key={k} className="rounded-full bg-[#F7FAFE] px-3 py-1 text-[#335FA3]">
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
              <EmptyState
                title="选择学生查看详情"
                description="从左侧选择一位学生，查看逐题批改与抽样审核结果。"
                className="py-12"
              />
            )}
          </section>
        </div>
      )}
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
          <h2 className="text-base font-semibold text-[#2B527F]">
            {detail.student_name} · 逐题批改
          </h2>
          <div className="mt-1 text-xs text-[#5B7496]">
            总分 {detail.total_score != null ? detail.total_score.toFixed(1) : "—"} · 状态{" "}
            {SUB_STATUS_LABEL[detail.status] ?? detail.status}
            {detail.sampling_done ? " · 抽样审核已完成" : " · 尚有未完成审核"}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onRegrade}
          className="field px-3 py-1.5 text-xs text-[#335FA3] hover:bg-[#F7FAFE] disabled:opacity-50"
        >
          重新批改
        </button>
      </div>

      <Reveal key={detail.submission_id} selector="li" stagger={0.03}>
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
      </Reveal>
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
  // 批改三态（仅用于展示）：待人工复核 > 正确 > 错误
  const effectiveScore = item.teacher_score ?? item.ai_score;
  const needsReview = needManual || item.ai_review === "needs_review" || (needSampledReview && !reviewed);
  const gradeState = needsReview
    ? ("review" as const)
    : effectiveScore != null && effectiveScore >= item.full_score - 1e-6
      ? ("correct" as const)
      : ("wrong" as const);
  const gradeStateLabel = needManual
    ? "待人工复核"
    : item.ai_review === "needs_review"
      ? "AI 复核存疑"
      : needSampledReview && !reviewed
        ? "待抽样审核"
        : undefined;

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
          ? "border-[#F6D8D0] bg-[#FBECEA]"
          : item.sampled && !reviewed
            ? "border-[#f0dfb5] bg-[#FBF3DF]"
            : "border-[#EDF3FA]"
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-[#2B527F]">第 {item.order_index} 题</span>
        <StatePill state={gradeState} label={gradeStateLabel} />
        <span className="rounded-full bg-[#EAF1FB] px-2 py-0.5 text-[#335FA3]">{item.question_type}</span>
        {item.sampled && (
          <span className="rounded-full bg-[#FBF3DF] px-2 py-0.5 text-[#A66A12]">
            抽样审核{reviewed ? ` · ${item.teacher_review === "approved" ? "已确认" : "已改分"}` : " · 待审"}
          </span>
        )}
        {item.error_type && (
          <span className="rounded-full bg-[#F7FAFE] px-2 py-0.5 text-[#A66A12]">
            {item.error_type} {ERROR_TYPE_LABEL[item.error_type] ?? ""}
          </span>
        )}
      </div>

      <MathText className="whitespace-pre-wrap text-sm text-[#2B527F]" text={item.stem} />
      {item.options && item.options.length > 0 && (
        <div className="mt-1 space-y-0.5 text-sm text-[#335FA3]">
          {item.options.map((opt, idx) => (
            <p key={idx}>
              <MathText text={String(opt)} />
            </p>
          ))}
        </div>
      )}

      <div className="mt-3 grid gap-2 text-sm md:grid-cols-2">
        <div className="rounded-lg bg-[#F7FAFE] p-3">
          <div className="mb-1 text-xs text-[#5B7496]">学生答案</div>
          {item.student_answer ? (
            <MathText className="whitespace-pre-wrap text-[#2B527F]" text={item.student_answer} />
          ) : (
            <span className="text-[#5B7496]">（未作答）</span>
          )}
          {item.student_images.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {item.student_images.map((p) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={p}
                  src={`/uploads/${p}`}
                  alt="学生作答图片"
                  className="h-24 w-24 rounded-lg border border-[#E1EAF6] object-cover"
                />
              ))}
            </div>
          )}
        </div>
        <div className="rounded-lg bg-[#F7FAFE] p-3">
          <div className="mb-1 flex items-center gap-2 text-xs text-[#5B7496]">
            <span>AI 批改：{item.ai_score != null ? `${item.ai_score} / ${item.full_score}` : "待人工"}</span>
            {item.teacher_score != null && (
              <span className="font-medium text-[#335FA3]">教师分：{item.teacher_score}</span>
            )}
          </div>
          {item.feedback && <p className="text-[#335FA3]">{item.feedback}</p>}
          {item.ai_review_comment && (
            <p className="mt-1 text-xs text-[#A66A12]">AI 复核意见：{item.ai_review_comment}</p>
          )}
          {item.answer && (
            <p className="mt-2 text-xs text-[#5B7496]">
              标准答案：<MathText text={item.answer} />
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label>
          <span className="mb-1 block text-xs text-[#5B7496]">教师分数（满分 {item.full_score}）</span>
          <input
            type="number"
            min={0}
            max={item.full_score}
            step="0.5"
            className="w-28 field px-2 py-1.5 text-sm outline-none focus:border-[#3E72BE]"
            value={score}
            onChange={(e) => setScore(e.target.value)}
          />
        </label>
        <label>
          <span className="mb-1 block text-xs text-[#5B7496]">错误类型</span>
          <select
            className="field px-2 py-1.5 text-sm outline-none focus:border-[#3E72BE]"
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
          <span className="mb-1 block text-xs text-[#5B7496]">教师评语（可选）</span>
          <input
            className="w-full field px-2 py-1.5 text-sm outline-none focus:border-[#3E72BE]"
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
              className="rounded-lg bg-[#3E72BE] px-3 py-1.5 text-xs text-white hover:bg-[#335FA3] disabled:opacity-50"
            >
              保存人工批改
            </button>
          ) : needSampledReview ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save("approve")}
                className="rounded-lg bg-[#3E72BE] px-3 py-1.5 text-xs text-white hover:bg-[#335FA3] disabled:opacity-50"
              >
                确认通过
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save("reject")}
                className="rounded-lg border border-[#C4463E] px-3 py-1.5 text-xs text-[#C4463E] hover:bg-[#FBECEA] disabled:opacity-50"
              >
                驳回改分
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save()}
              className="field px-3 py-1.5 text-xs text-[#335FA3] hover:bg-[#F7FAFE] disabled:opacity-50"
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
  const [resultView, setResultView] = useState<"recognize" | "diagnose">("recognize");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  function handleFileChange(next: File | null) {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const url = next ? URL.createObjectURL(next) : null;
    previewUrlRef.current = url;
    setPreviewUrl(url);
    setFile(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setDiagnosis(null);
    setRecognized(null);
    setResultView("recognize");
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
      setResultView("diagnose");
    } catch (err) {
      setError(err instanceof Error ? err.message : "识别或诊断失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && <AlertBar tone="error">{error}</AlertBar>}

      <form onSubmit={handleSubmit} aria-busy={loading} className="panel p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">
              手写解题图片 <span className="font-normal text-[#6B7E96]">（与下方解题过程至少填一项）</span>
            </span>
            <input
              type="file"
              accept="image/*"
              className="w-full field px-3 py-2 text-sm"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            />
            {file && previewUrl && (
              <span className="mt-2 block overflow-hidden rounded-xl border border-[#E1EAF6] bg-[#F7FAFE]">
                <span className="relative block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrl}
                    alt="待识别的手写解题图片预览"
                    className="mx-auto block max-h-[200px] max-w-full object-contain"
                  />
                  <OcrScan active={loading} />
                  {loading && (
                    <span className="absolute inset-x-0 bottom-0 block bg-gradient-to-t from-white/95 to-transparent px-2 pb-2 pt-6">
                      <span className="inline-flex rounded-full border border-[#E1EAF6] bg-white/95 px-2.5 py-1 shadow-sm">
                        <DerivationLoader
                          compact
                          stages={["正在识别手写步骤", "正在匹配考点", "正在生成诊断"]}
                        />
                      </span>
                    </span>
                  )}
                </span>
              </span>
            )}
          </label>
          <label>
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">考点编码（可选）</span>
            <input
              className="w-full field px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
              placeholder="H-T0-001-00"
              value={pointCode}
              onChange={(e) => setPointCode(e.target.value)}
            />
          </label>
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">题目（可选）</span>
            <input
              className="w-full field px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
              placeholder="例如：求函数 f(x)=x^2-2x 的单调区间"
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
            />
          </label>
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">
              解题过程文本 <span className="font-normal text-[#6B7E96]">（与图片至少填一项，按行分步）</span>
            </span>
            <textarea
              rows={4}
              className="w-full field px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
              placeholder={"第一步：求导 f'(x)=2x-2\n第二步：令导数为 0 得 x=1"}
              value={textHint}
              onChange={(e) => setTextHint(e.target.value)}
            />
          </label>
          <label className="md:col-span-2">
            <span className="mb-1 block text-sm font-medium text-[#335FA3]">标准解法（可选）</span>
            <textarea
              rows={3}
              className="w-full field px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
              placeholder="用于对照诊断的标准解题过程"
              value={standardSolution}
              onChange={(e) => setStandardSolution(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-[#3E72BE] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#335FA3] disabled:opacity-60"
          >
            {loading && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
            {loading ? "识别诊断中…" : "开始识别与诊断"}
          </button>
          {loading && (
            <DerivationLoader compact stages={["正在识别手写步骤", "正在匹配考点", "正在生成诊断"]} />
          )}
        </div>
      </form>

      {(recognized || diagnosis) && (
        <section className="panel p-6 md:p-8">
          <div className="mb-6 border-b border-[#EDF3FA] pb-4">
            <SegmentedTabs
              items={[
                { key: "recognize", label: "识别结果", ready: Boolean(recognized) },
                { key: "diagnose", label: "诊断结果", ready: Boolean(diagnosis) },
              ]}
              value={resultView}
              onChange={setResultView}
            />
          </div>

          {resultView === "recognize" && recognized && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-sm text-[#5B7496]">
                <StatePill
                  state={recognized.status === "recognized" ? "correct" : "review"}
                  label={recognized.status === "recognized" ? "已识别" : "未识别"}
                />
                {recognized.note && <span>{recognized.note}</span>}
              </div>
              {recognized.structured_steps.length === 0 ? (
                <p className="rounded-xl bg-[#FBF3DF] px-4 py-3 text-sm text-[#A66A12]">
                  图片未识别出解题步骤（图片模糊或识别失败）。请在上方「解题过程文本」中手动输入后重新提交。
                </p>
              ) : (
                <Reveal key={`rec-${recognized.submission_id ?? recognized.structured_steps.length}`} selector="li" stagger={0.035}>
                  <ol className="ml-1 space-y-3 border-l-2 border-[#D7E5F7] pl-5 text-sm text-[#2B527F]">
                    {recognized.structured_steps.map((step, idx) => (
                      <li key={idx} className="relative">
                        <span className="absolute -left-[26px] top-1.5 h-2 w-2 rounded-full bg-[#3E72BE]" />
                        第 {step.index ?? idx + 1} 步：<MathText text={step.content} />
                      </li>
                    ))}
                  </ol>
                </Reveal>
              )}
            </div>
          )}

          {resultView === "diagnose" && diagnosis && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start gap-2">
                <StatePill
                  state={diagnosis.error_count > 0 ? "wrong" : diagnosis.diagnosed === false ? "review" : "correct"}
                  label={
                    diagnosis.diagnosed === false
                      ? "无法诊断"
                      : diagnosis.error_count > 0
                        ? `发现 ${diagnosis.error_count} 处错误`
                        : "未发现错误"
                  }
                />
                <p className="min-w-0 flex-1 text-sm text-[#335FA3]">
                  <MathText text={diagnosis.summary} />
                </p>
              </div>
              {diagnosis.error_count > 0 ? (
                <Reveal selector="li" stagger={0.035}>
                  <ul className="ml-1 space-y-4 border-l-2 border-[#D7E5F7] pl-5">
                    {diagnosis.errors.map((err, idx) => (
                      <li key={idx} className="relative rounded-xl border border-[#EDF3FA] p-4 text-sm">
                        <span className="absolute -left-[26px] top-5 h-2 w-2 rounded-full bg-[#C4463E]" />
                        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                          <StatePill state="wrong" label="错误" />
                          <span className="rounded-full bg-[#FBECEA] px-2 py-0.5 text-[#C4463E]">
                            {err.error_type}
                          </span>
                          {err.step_index != null && <span className="text-[#2B527F]">第 {err.step_index} 步</span>}
                          {err.location && <span className="text-[#5B7496]">{err.location}</span>}
                        </div>
                        <p className="text-[#335FA3]">
                          <MathText text={err.reason} />
                        </p>
                      </li>
                    ))}
                  </ul>
                </Reveal>
              ) : diagnosis.diagnosed !== false ? (
                <p className="flex items-center gap-1.5 text-sm text-[#2E7D5B]">
                  <CheckCircle2 size={15} aria-hidden="true" /> 未发现明显错误。
                </p>
              ) : null}
              {diagnosis.weak_points.length > 0 && (
                <p className="text-xs text-[#5B7496]">关联薄弱考点：{diagnosis.weak_points.join("、")}</p>
              )}
            </div>
          )}

          {((resultView === "recognize" && !recognized) || (resultView === "diagnose" && !diagnosis)) && (
            <p className="text-sm text-[#5B7496]">本次尚无该阶段结果，请检查上方提示后重新提交。</p>
          )}
        </section>
      )}
    </div>
  );
}