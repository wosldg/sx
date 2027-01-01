"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";

import AnalyticsWorkbench from "@/components/teacher/AnalyticsWorkbench";
import * as analyticsApi from "@/lib/api/analytics";
import type { AnalyticsReport, WeakPointsResponse } from "@/lib/api/analytics";
import { ApiError } from "@/lib/api/client";
import * as classroomApi from "@/lib/api/classroom";
import type { ClassMember, SchoolClass } from "@/lib/api/classroom";
import * as gradingApi from "@/lib/api/grading";
import type { GradingAssignment, GradingQualityReport } from "@/lib/api/grading";
import * as questionApi from "@/lib/api/question";

const ReactECharts = dynamic(() => import("echarts-for-react"), { ssr: false });

const ERROR_TYPE_LABEL: Record<string, string> = {
  E1: "概念偏差",
  E2: "公式误用",
  E3: "运算失误",
  E4: "逻辑漏洞",
  E5: "审题遗漏",
  E6: "方法选错",
  E7: "书写规范",
};

function pct(v?: number | null): string {
  if (v == null) return "—";
  return `${Math.round(v * 100)}%`;
}

export default function TeacherAnalyticsPage() {
  const [view, setView] = useState<"workbench" | "classroom">("workbench");
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [newClassName, setNewClassName] = useState("");
  const [activeClassId, setActiveClassId] = useState<string>("");
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [memberEmail, setMemberEmail] = useState("");
  const [assignments, setAssignments] = useState<GradingAssignment[]>([]);
  const [reportPaperId, setReportPaperId] = useState<string>("");
  const [reports, setReports] = useState<AnalyticsReport[]>([]);
  const [selected, setSelected] = useState<AnalyticsReport | null>(null);
  const [questionOrder, setQuestionOrder] = useState<Record<string, number>>({});
  const [quality, setQuality] = useState<GradingQualityReport | null>(null);
  const [qualityLoading, setQualityLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [weakPoints, setWeakPoints] = useState<WeakPointsResponse | null>(null);
  const [weakLoading, setWeakLoading] = useState(false);
  // 加载结果三态：无权限（403）/ 加载失败 / 正常（含暂无数据）
  const [weakError, setWeakError] = useState<"" | "forbidden" | "failed">("");


  const loadClasses = useCallback(async () => {
    try {
      const rows = await classroomApi.listClasses();
      setClasses(rows);
      setActiveClassId((prev) => prev || rows[0]?.id || "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载班级失败");
    }
  }, []);

  const loadReports = useCallback(async (classId: string) => {
    try {
      const res = await analyticsApi.listClassReports({
        class_id: classId || undefined,
        limit: 20,
      });
      setReports(res.items);
      setSelected(res.items[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载学情报告失败");
    }
  }, []);

  const loadQuality = useCallback(async (cid: string, pid: string) => {
    setQualityLoading(true);
    try {
      const report = await gradingApi.getQualityReport({
        class_id: cid || undefined,
        paper_id: pid || undefined,
      });
      setQuality(report);
    } catch {
      setQuality(null);
    } finally {
      setQualityLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQuality(activeClassId, reportPaperId);
  }, [activeClassId, reportPaperId, loadQuality]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    void loadReports(activeClassId);
  }, [activeClassId, loadReports]);

  useEffect(() => {
    if (!activeClassId) {
      setMembers([]);
      setAssignments([]);
      return;
    }
    setReportPaperId("");
    classroomApi
      .listClassMembers(activeClassId)
      .then(setMembers)
      .catch(() => setMembers([]));
    gradingApi
      .listGradingAssignments(activeClassId)
      .then(setAssignments)
      .catch(() => setAssignments([]));
  }, [activeClassId]);

  // 作业维度报告：取试卷题目顺序，把 question_id 映射为「第 N 题」
  useEffect(() => {
    const pid = selected?.payload?.paper_id;
    if (!pid) {
      setQuestionOrder({});
      return;
    }
    questionApi
      .getPaper(pid)
      .then((paper) => {
        const map: Record<string, number> = {};
        for (const it of paper.items ?? []) {
          map[String(it.question_id)] = it.order_index;
        }
        setQuestionOrder(map);
      })
      .catch(() => setQuestionOrder({}));
  }, [selected]);

  const loadWeakPoints = useCallback(async () => {
    if (!activeClassId) {
      setWeakPoints(null);
      setWeakError("");
      return;
    }
    setWeakLoading(true);
    setWeakError("");
    try {
      setWeakPoints(await analyticsApi.getClassWeakPoints(activeClassId, 10));
    } catch (e) {
      setWeakPoints(null);
      setWeakError(e instanceof ApiError && e.status === 403 ? "forbidden" : "failed");
    } finally {
      setWeakLoading(false);
    }
  }, [activeClassId]);

  useEffect(() => {
    void loadWeakPoints();
  }, [loadWeakPoints]);

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!newClassName.trim()) return;
    try {
      const created = await classroomApi.createClass({ name: newClassName.trim() });
      setNewClassName("");
      setActiveClassId(created.id);
      setMessage(`已创建班级「${created.name}」`);
      await loadClasses();
    } catch (e) {
      setError(e instanceof Error ? e.message : "创建班级失败");
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!activeClassId || !memberEmail.trim()) return;
    try {
      await classroomApi.addClassMember(activeClassId, { student_email: memberEmail.trim() });
      setMemberEmail("");
      setMessage("已添加学生到班级");
      setMembers(await classroomApi.listClassMembers(activeClassId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "添加成员失败");
    }
  }

  async function handleGenerateReport() {
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const paper = assignments.find((a) => a.paper_id === reportPaperId);
      const report = await analyticsApi.generateClassReport({
        class_id: activeClassId || undefined,
        paper_id: reportPaperId || undefined,
        title: paper ? `作业学情：${paper.title}` : "班级学情分析报告",
      });
      setSelected(report);
      setMessage(paper ? `已生成作业「${paper.title}」学情报告` : "学情报告已生成");
      await loadReports(activeClassId);
      setSelected(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成报告失败");
    } finally {
      setLoading(false);
    }
  }

  const payload = selected?.payload;
  const isPaperReport = Boolean(payload?.paper_id);
  const distribution = payload?.error_type_distribution ?? {};
  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) ?? null,
    [classes, activeClassId],
  );
  const memberName = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of members) {
      map[m.student_id] = m.username || m.email || m.student_id;
    }
    return map;
  }, [members]);

  const scoreStats = payload?.score_stats;
  const bands = scoreStats?.bands ?? {};
  const bandEntries = Object.entries(bands).sort((a, b) => parseInt(a[0]) - parseInt(b[0]));
  // 报告内的薄弱考点（来自报告 payload），与下方班级实时诊断的 weakPoints state 区分
  const reportWeakPoints = payload?.weak_points ?? [];
  const lowQuestions = (payload?.question_score_rates ?? []).slice(0, 10);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#E1EAF6] bg-white px-5 py-3 shadow-sm">
        <span className="text-sm font-medium text-[#2B527F]">当前班级</span>
        {classes.length === 0 ? (
          <span className="text-xs text-[#5B7496]">
            暂无班级，到「班级管理与诊断统计」创建班级后，可在这里切换查看不同班级的学情。
          </span>
        ) : (
          <>
            <select
              aria-label="选择班级"
              value={activeClassId}
              onChange={(e) => setActiveClassId(e.target.value)}
              className="min-w-[160px] rounded-xl border border-[#E1EAF6] bg-white px-3 py-1.5 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-[#5B7496]">
              共 {classes.length} 个班级 · 切换后学情报告、工作台数据均只统计所选班级
            </span>
          </>
        )}
      </div>

      <div className="inline-flex flex-wrap gap-1 rounded-xl bg-[#EDF3FA] p-1" role="tablist" aria-label="学情分析视图">
        <button
          type="button"
          role="tab"
          aria-selected={view === "workbench"}
          onClick={() => setView("workbench")}
          className={`rounded-lg px-4 py-1.5 text-sm transition-colors ${
            view === "workbench"
              ? "bg-white font-semibold text-[#2B527F] shadow-[0_1px_2px_rgba(43,82,127,0.08)]"
              : "text-[#5B7496] hover:text-[#2B527F]"
          }`}
        >
          学情数据分析工作台
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "classroom"}
          onClick={() => setView("classroom")}
          className={`rounded-lg px-4 py-1.5 text-sm transition-colors ${
            view === "classroom"
              ? "bg-white font-semibold text-[#2B527F] shadow-[0_1px_2px_rgba(43,82,127,0.08)]"
              : "text-[#5B7496] hover:text-[#2B527F]"
          }`}
        >
          班级管理与诊断统计
        </button>
      </div>

      {view === "workbench" ? (
        <AnalyticsWorkbench key={activeClassId || "all"} className={activeClass?.name ?? ""} />
      ) : (
      <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#2B527F]">学情分析</h1>
        <p className="mt-1 text-sm text-[#5B7496]">
          班级管理 + 学情报告：可按作业维度聚合逐题批改数据（提交率/得分率/薄弱考点/高频错题/排名），也可生成班级汇总报告。
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-[#FBECEA] px-4 py-3 text-sm text-[#C4463E]">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl bg-[#EAF1FB] px-4 py-3 text-sm text-[#2B527F]">{message}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-base font-semibold text-[#2B527F]">班级管理</h2>
          <form onSubmit={handleCreateClass} className="mb-4 flex gap-2">
            <input
              className="flex-1 rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
              placeholder="新建班级名称，如 高一(1)班"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
            />
            <button
              type="submit"
              className="rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white hover:bg-[#335FA3]"
            >
              创建
            </button>
          </form>

          <div className="mb-4 flex flex-wrap gap-2">
            {classes.length === 0 ? (
              <p className="text-sm text-[#5B7496]">暂无班级，请先创建。</p>
            ) : (
              classes.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => setActiveClassId(cls.id)}
                  className={`rounded-xl border px-3 py-1.5 text-sm ${
                    activeClassId === cls.id
                      ? "border-[#3E72BE] bg-[#EAF1FB] text-[#2B527F]"
                      : "border-[#E1EAF6] text-[#2C3E50] hover:bg-[#F7FAFE]"
                  }`}
                >
                  {cls.name}
                </button>
              ))
            )}
          </div>

          {activeClassId && (
            <>
              <form onSubmit={handleAddMember} className="mb-3 flex gap-2">
                <input
                  type="email"
                  className="flex-1 rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm outline-none focus:border-[#3E72BE]"
                  placeholder="输入学生注册邮箱添加成员"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                />
                <button
                  type="submit"
                  className="rounded-xl border border-[#E1EAF6] px-4 py-2 text-sm text-[#2C3E50] hover:bg-[#F7FAFE]"
                >
                  添加
                </button>
              </form>
              {members.length === 0 ? (
                <p className="text-sm text-[#5B7496]">该班级暂无学生。</p>
              ) : (
                <ul className="space-y-1 text-sm text-[#2C3E50]">
                  {members.map((m) => (
                    <li key={m.id} className="rounded-lg bg-[#F7FAFE] px-3 py-2">
                      {m.username ?? "学生"}（{m.email ?? m.student_id}）
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className="rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#2B527F]">学情报告</h2>
              <label className="mt-2 block">
                <span className="mb-1 block text-xs text-[#5B7496]">报告维度</span>
                <select
                  className="min-w-[220px] rounded-xl border border-[#E1EAF6] px-3 py-1.5 text-sm outline-none focus:border-[#3E72BE]"
                  value={reportPaperId}
                  onChange={(e) => setReportPaperId(e.target.value)}
                >
                  <option value="">班级汇总（单图诊断/错题本）</option>
                  {assignments.map((a) => (
                    <option key={a.paper_id} value={a.paper_id}>
                      按作业：{a.title}（{a.n_submissions}/{a.n_members} 已提交）
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGenerateReport()}
              className="rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white hover:bg-[#335FA3] disabled:opacity-60"
            >
              {loading ? "生成中…" : "生成学情报告"}
            </button>
          </div>

          {reports.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelected(r)}
                  className={`rounded-xl border px-3 py-1.5 text-xs ${
                    selected?.id === r.id
                      ? "border-[#3E72BE] bg-[#EAF1FB] text-[#2B527F]"
                      : "border-[#E1EAF6] text-[#2C3E50] hover:bg-[#F7FAFE]"
                  }`}
                >
                  {new Date(r.created_at).toLocaleString()} · {r.title}
                </button>
              ))}
            </div>
          )}

          {selected && payload ? (
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-[#2B527F]">
                  {isPaperReport ? `作业：${payload.paper_title ?? ""}` : selected.title}
                </h3>
                <p className="mt-0.5 text-xs text-[#5B7496]">
                  {isPaperReport ? "按作业维度聚合逐题批改数据" : "班级汇总（单图诊断 + 错题本）"}
                </p>
              </div>

              {isPaperReport ? (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label="提交率" value={pct(payload.submission_rate)} />
                    <StatCard
                      label="平均分"
                      value={scoreStats?.avg != null ? scoreStats.avg.toFixed(1) : "—"}
                    />
                    <StatCard
                      label="最高 / 最低"
                      value={`${scoreStats?.max ?? "—"} / ${scoreStats?.min ?? "—"}`}
                    />
                    <StatCard
                      label="提交数"
                      value={`${payload.n_submissions ?? 0}/${payload.n_members ?? 0}`}
                    />
                  </div>

                  {bandEntries.length > 0 && (
                    <div>
                      <h4 className="mb-2 text-sm font-medium text-[#2B527F]">分数段分布</h4>
                      <ReactECharts
                        style={{ height: 220 }}
                        option={{
                          grid: { left: 40, right: 16, top: 24, bottom: 28 },
                          tooltip: { trigger: "axis" },
                          xAxis: {
                            type: "category",
                            data: bandEntries.map(([b]) => `${b}分`),
                            axisLabel: { color: "#5B7496", fontSize: 11 },
                          },
                          yAxis: {
                            type: "value",
                            minInterval: 1,
                            axisLabel: { color: "#5B7496", fontSize: 11 },
                            splitLine: { lineStyle: { color: "#EDF3FA" } },
                          },
                          series: [
                            {
                              type: "bar",
                              data: bandEntries.map(([, n]) => n),
                              barMaxWidth: 42,
                              itemStyle: { color: "#3E72BE", borderRadius: [4, 4, 0, 0] },
                              label: {
                                show: true,
                                position: "top",
                                color: "#2C3E50",
                                fontSize: 11,
                              },
                            },
                          ],
                        }}
                      />
                    </div>
                  )}

                  <div>
                    <h4 className="mb-2 text-sm font-medium text-[#2B527F]">薄弱考点（得分率升序）</h4>
                    {reportWeakPoints.length === 0 ? (
                      <p className="text-sm text-[#5B7496]">暂无数据。</p>
                    ) : (
                      <ReactECharts
                        style={{ height: Math.max(180, reportWeakPoints.slice(0, 10).length * 34 + 60) }}
                        option={{
                          grid: { left: 110, right: 46, top: 12, bottom: 24 },
                          tooltip: {
                            trigger: "axis",
                            axisPointer: { type: "shadow" },
                            valueFormatter: (v: number) => `${v}%`,
                          },
                          xAxis: {
                            type: "value",
                            max: 100,
                            axisLabel: { color: "#5B7496", fontSize: 11, formatter: "{value}%" },
                            splitLine: { lineStyle: { color: "#EDF3FA" } },
                          },
                          yAxis: {
                            type: "category",
                            data: reportWeakPoints
                              .slice(0, 10)
                              .map((w) => w.point_code)
                              .reverse(),
                            axisLabel: { color: "#2C3E50", fontSize: 11 },
                          },
                          series: [
                            {
                              type: "bar",
                              data: reportWeakPoints
                                .slice(0, 10)
                                .map((w) => Math.round((w.score_rate ?? 0) * 1000) / 10)
                                .reverse(),
                              barMaxWidth: 18,
                              itemStyle: { color: "#3E72BE", borderRadius: [0, 4, 4, 0] },
                              label: {
                                show: true,
                                position: "right",
                                color: "#A66A12",
                                fontSize: 11,
                                formatter: "{c}%",
                              },
                            },
                          ],
                        }}
                      />
                    )}
                  </div>

                  <div>
                    <h4 className="mb-2 text-sm font-medium text-[#2B527F]">高频错题（得分率升序前 10）</h4>
                    {lowQuestions.length === 0 ? (
                      <p className="text-sm text-[#5B7496]">暂无数据。</p>
                    ) : (
                      <ReactECharts
                        style={{ height: Math.max(180, lowQuestions.length * 34 + 60) }}
                        option={{
                          grid: { left: 110, right: 46, top: 12, bottom: 24 },
                          tooltip: {
                            trigger: "axis",
                            axisPointer: { type: "shadow" },
                            valueFormatter: (v: number) => `${v}%`,
                          },
                          xAxis: {
                            type: "value",
                            max: 100,
                            axisLabel: { color: "#5B7496", fontSize: 11, formatter: "{value}%" },
                            splitLine: { lineStyle: { color: "#EDF3FA" } },
                          },
                          yAxis: {
                            type: "category",
                            data: lowQuestions
                              .map((q) => {
                                const order = questionOrder[q.question_id];
                                return order != null ? `第${order}题` : q.question_id.slice(0, 6);
                              })
                              .reverse(),
                            axisLabel: { color: "#2C3E50", fontSize: 11 },
                          },
                          series: [
                            {
                              type: "bar",
                              data: lowQuestions
                                .map((q) => Math.round((q.score_rate ?? 0) * 1000) / 10)
                                .reverse(),
                              barMaxWidth: 18,
                              itemStyle: { color: "#d98b5f", borderRadius: [0, 4, 4, 0] },
                              label: {
                                show: true,
                                position: "right",
                                color: "#A66A12",
                                fontSize: 11,
                                formatter: "{c}%",
                              },
                            },
                          ],
                        }}
                      />
                    )}
                  </div>

                  {(payload.student_ranking ?? []).length > 0 && (
                    <div>
                      <h4 className="mb-2 text-sm font-medium text-[#2B527F]">学生排名</h4>
                      <ol className="space-y-1 text-sm">
                        {(payload.student_ranking ?? []).map((s, idx) => (
                          <li
                            key={s.student_id}
                            className="flex items-center justify-between rounded-lg bg-[#F7FAFE] px-3 py-1.5"
                          >
                            <span className="text-[#2B527F]">
                              {idx + 1}. {s.name || memberName[s.student_id] || s.student_id.slice(0, 8)}
                            </span>
                            <span className="font-medium text-[#2C3E50]">{s.total_score} 分</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </>
              ) : (
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl bg-[#F7FAFE] p-3">
                    <p className="text-2xl font-bold text-[#335FA3]">
                      {payload.total_submissions ?? 0}
                    </p>
                    <p className="text-xs text-[#5B7496]">提交总数</p>
                  </div>
                  <div className="rounded-xl bg-[#F7FAFE] p-3">
                    <p className="text-2xl font-bold text-[#335FA3]">
                      {payload.diagnosed_submissions ?? 0}
                    </p>
                    <p className="text-xs text-[#5B7496]">已诊断</p>
                  </div>
                  <div className="rounded-xl bg-[#F7FAFE] p-3">
                    <p className="text-2xl font-bold text-[#335FA3]">
                      {payload.notebook_count ?? 0}
                    </p>
                    <p className="text-xs text-[#5B7496]">错题本条目</p>
                  </div>
                </div>
              )}

              <div>
                <h4 className="mb-2 text-sm font-medium text-[#2B527F]">错误类型分布</h4>
                {Object.keys(distribution).length === 0 ? (
                  <p className="text-sm text-[#5B7496]">暂无诊断数据。</p>
                ) : (
                  <ReactECharts
                    style={{ height: 260 }}
                    option={{
                      tooltip: { trigger: "item", formatter: "{b}: {c}（{d}%）" },
                      legend: {
                        bottom: 0,
                        type: "scroll",
                        textStyle: { color: "#2C3E50", fontSize: 11 },
                      },
                      series: [
                        {
                          type: "pie",
                          radius: ["38%", "66%"],
                          center: ["50%", "44%"],
                          itemStyle: { borderColor: "#FFFFFF", borderWidth: 2 },
                          label: { formatter: "{b}: {c}", color: "#2C3E50", fontSize: 11 },
                          data: Object.entries(distribution).map(([type, count]) => ({
                            name: `${type} ${ERROR_TYPE_LABEL[type] ?? ""}`,
                            value: count,
                          })),
                        },
                      ],
                    }}
                  />
                )}
              </div>

              {!isPaperReport && (
                <div>
                  <h4 className="mb-2 text-sm font-medium text-[#2B527F]">薄弱考点</h4>
                  {reportWeakPoints.length === 0 ? (
                    <p className="text-sm text-[#5B7496]">暂无薄弱考点统计。</p>
                  ) : (
                    <ul className="space-y-1 text-sm text-[#2C3E50]">
                      {reportWeakPoints.map((item) => (
                        <li key={item.point_code}>
                          {item.point_code}：{item.error_count ?? 0} 次错误
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-[#5B7496]">点击「生成学情报告」查看统计结果。</p>
          )}
        </section>
      </div>
      </div>
      )}

      <section className="rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#2B527F]">批改质量报告（AI vs 教师）</h2>
            <p className="mt-0.5 text-xs text-[#5B7496]">
              {reportPaperId ? "当前作业维度" : "当前班级全部作业"} · 统计抽样审核中教师改分与 AI 评分的差异
            </p>
          </div>
          <button
            type="button"
            disabled={qualityLoading}
            onClick={() => void loadQuality(activeClassId, reportPaperId)}
            className="rounded-xl border border-[#E1EAF6] px-3 py-1.5 text-xs text-[#2C3E50] hover:bg-[#F7FAFE] disabled:opacity-60"
          >
            {qualityLoading ? "加载中…" : "刷新"}
          </button>
        </div>
        {!quality ? (
          <p className="text-sm text-[#5B7496]">选择班级后加载批改质量统计。</p>
        ) : quality.summary.reviewed === 0 ? (
          <p className="text-sm text-[#5B7496]">
            暂无已审核题目（完成抽样审核 / 教师改分后生成统计）。
          </p>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <StatCard label="已审核题次" value={String(quality.summary.reviewed)} />
              <StatCard label="教师改分" value={String(quality.summary.changed)} />
              <StatCard label="一致率" value={pct(quality.summary.agreement_rate)} />
              <StatCard
                label="平均绝对偏差"
                value={quality.summary.mae != null ? quality.summary.mae.toFixed(2) : "—"}
              />
              <StatCard
                label="偏置（教师−AI）"
                value={quality.summary.bias != null ? quality.summary.bias.toFixed(2) : "—"}
              />
            </div>
            {quality.by_question_type.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-medium text-[#2B527F]">按题型</h4>
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#EDF3FA] text-xs text-[#5B7496]">
                      <th className="py-1.5 pr-3">题型</th>
                      <th className="py-1.5 pr-3">已审核</th>
                      <th className="py-1.5 pr-3">改分</th>
                      <th className="py-1.5 pr-3">MAE</th>
                      <th className="py-1.5 pr-3">偏置</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quality.by_question_type.map((row) => (
                      <tr key={row.question_type} className="border-b border-[#F7FAFE] text-[#2C3E50]">
                        <td className="py-1.5 pr-3 font-medium text-[#2B527F]">{row.question_type}</td>
                        <td className="py-1.5 pr-3">{row.reviewed}</td>
                        <td className="py-1.5 pr-3">{row.changed}</td>
                        <td className="py-1.5 pr-3">{row.mae ?? "—"}</td>
                        <td className="py-1.5 pr-3">{row.bias ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {quality.changed_samples.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-medium text-[#2B527F]">
                  改分样例（按分差降序，前 20）
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#EDF3FA] text-[#5B7496]">
                        <th className="py-1.5 pr-3">作业</th>
                        <th className="py-1.5 pr-3">学生</th>
                        <th className="py-1.5 pr-3">题号</th>
                        <th className="py-1.5 pr-3">题型</th>
                        <th className="py-1.5 pr-3">AI 分</th>
                        <th className="py-1.5 pr-3">教师分</th>
                        <th className="py-1.5 pr-3">差值</th>
                        <th className="py-1.5 pr-3">评语</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quality.changed_samples.map((s, idx) => (
                        <tr key={`${s.submission_id}-${s.order_index}-${idx}`} className="border-b border-[#F7FAFE] text-[#2C3E50]">
                          <td className="py-1.5 pr-3">{s.paper_title}</td>
                          <td className="py-1.5 pr-3">{s.student_name}</td>
                          <td className="py-1.5 pr-3">第 {s.order_index} 题</td>
                          <td className="py-1.5 pr-3">{s.question_type ?? "—"}</td>
                          <td className="py-1.5 pr-3">{s.ai_score ?? "—"}</td>
                          <td className="py-1.5 pr-3">{s.teacher_score ?? "—"}</td>
                          <td className={`py-1.5 pr-3 font-medium ${s.diff >= 0 ? "text-[#2E7D5B]" : "text-[#C4463E]"}`}>
                            {s.diff > 0 ? `+${s.diff}` : s.diff}
                          </td>
                          <td className="max-w-[220px] truncate py-1.5 pr-3" title={s.teacher_comment ?? ""}>
                            {s.teacher_comment || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {view === "classroom" && (
      <div className="space-y-6">
      {/* 薄弱考点定位（FR-12，实时按班级诊断/错题本数据聚合） */}
      <section className="rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#2B527F]">薄弱考点定位</h2>
            <p className="mt-0.5 text-xs text-[#5B7496]">
              {weakPoints?.error_rate_definition ??
                "按班级批改诊断与错题本数据聚合，按错误率排序定位薄弱考点（仅本班数据）。"}
            </p>
          </div>
          {activeClassId && (
            <button
              type="button"
              disabled={weakLoading}
              onClick={() => void loadWeakPoints()}
              className="rounded-xl border border-[#E1EAF6] px-4 py-1.5 text-sm text-[#2C3E50] hover:bg-[#F7FAFE] disabled:opacity-60"
            >
              {weakLoading ? "统计中…" : "刷新统计"}
            </button>
          )}
        </div>
        {!activeClassId ? (
          <p className="text-sm text-[#5B7496]">请先选择班级。</p>
        ) : weakLoading ? (
          <p className="text-sm text-[#5B7496]">正在统计…</p>
        ) : weakError === "forbidden" ? (
          <p className="text-sm text-[#C4463E]">
            无权限：仅本班班主任或管理员可查看该班级薄弱考点。
          </p>
        ) : weakError === "failed" ? (
          <div className="flex items-center gap-3">
            <p className="text-sm text-[#C4463E]">薄弱考点加载失败，请稍后重试。</p>
            <button
              type="button"
              onClick={() => void loadWeakPoints()}
              className="rounded-xl border border-[#E1EAF6] px-3 py-1 text-xs text-[#2C3E50] hover:bg-[#F7FAFE]"
            >
              重试
            </button>
          </div>
        ) : !weakPoints ? (
          <p className="text-sm text-[#5B7496]">暂无数据。</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-[#F7FAFE] p-3">
                <p className="text-2xl font-bold text-[#335FA3]">{weakPoints.total_submissions}</p>
                <p className="text-xs text-[#5B7496]">提交总数</p>
              </div>
              <div className="rounded-xl bg-[#F7FAFE] p-3">
                <p className="text-2xl font-bold text-[#335FA3]">{weakPoints.diagnosed_submissions}</p>
                <p className="text-xs text-[#5B7496]">已诊断</p>
              </div>
              <div className="rounded-xl bg-[#F7FAFE] p-3">
                <p className="text-2xl font-bold text-[#335FA3]">{weakPoints.notebook_count}</p>
                <p className="text-xs text-[#5B7496]">错题本条目</p>
              </div>
            </div>
            {weakPoints.weak_points.length === 0 ? (
              <p className="text-sm text-[#5B7496]">
                该班级暂无错误数据，无法定位薄弱考点。
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#EDF3FA] text-left text-xs text-[#5B7496]">
                    <th className="px-3 py-2 font-medium">考点</th>
                    <th className="px-3 py-2 font-medium">错误次数</th>
                    <th className="px-3 py-2 font-medium">含错样本</th>
                    <th className="px-3 py-2 font-medium">错误率</th>
                    <th className="px-3 py-2 font-medium">高频错因</th>
                  </tr>
                </thead>
                <tbody>
                  {weakPoints.weak_points.map((item) => (
                    <tr key={item.point_code} className="border-b border-[#EDF3FA] last:border-0">
                      <td className="px-3 py-2">
                        <span className="font-medium text-[#2B527F]">
                          {item.point_name ?? item.point_code}
                        </span>
                        <span className="ml-2 text-xs text-[#5B7496]">{item.point_code}</span>
                        {item.theme && (
                          <span className="ml-2 text-xs text-[#5B7496]">（{item.theme}）</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[#2C3E50]">{item.error_count}</td>
                      <td className="px-3 py-2 text-[#2C3E50]">{item.error_sample_count ?? 0}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-2.5 w-28 rounded-full bg-[#EDF3FA]">
                            <div
                              className="h-2.5 rounded-full bg-[#D98B5F]"
                              style={{ width: `${Math.min(100, item.error_rate * 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-[#5B7496]">
                            {(item.error_rate * 100).toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs text-[#2C3E50]">
                        {item.top_error_types.join("、") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </section>
      </div>
      )}
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[#F7FAFE] p-3 text-center">
      <p className="text-xl font-bold text-[#335FA3]">{value}</p>
      <p className="mt-0.5 text-xs text-[#5B7496]">{label}</p>
    </div>
  );
}