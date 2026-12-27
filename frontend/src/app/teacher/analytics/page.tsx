"use client";

import { useCallback, useEffect, useState } from "react";

import * as analyticsApi from "@/lib/api/analytics";
import type { AnalyticsReport } from "@/lib/api/analytics";
import * as classroomApi from "@/lib/api/classroom";
import type { ClassMember, SchoolClass } from "@/lib/api/classroom";

export default function TeacherAnalyticsPage() {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [newClassName, setNewClassName] = useState("");
  const [activeClassId, setActiveClassId] = useState<string>("");
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [memberEmail, setMemberEmail] = useState("");
  const [reports, setReports] = useState<AnalyticsReport[]>([]);
  const [selected, setSelected] = useState<AnalyticsReport | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const loadClasses = useCallback(async () => {
    try {
      const rows = await classroomApi.listClasses();
      setClasses(rows);
      setActiveClassId((prev) => prev || rows[0]?.id || "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载班级失败");
    }
  }, []);

  const loadReports = useCallback(async () => {
    try {
      const res = await analyticsApi.listClassReports({ limit: 20 });
      setReports(res.items);
      setSelected((prev) => prev ?? res.items[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载学情报告失败");
    }
  }, []);

  useEffect(() => {
    void loadClasses();
    void loadReports();
  }, [loadClasses, loadReports]);

  useEffect(() => {
    if (!activeClassId) {
      setMembers([]);
      return;
    }
    classroomApi
      .listClassMembers(activeClassId)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [activeClassId]);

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
      const report = await analyticsApi.generateClassReport({
        class_id: activeClassId || undefined,
        title: "班级学情分析报告",
      });
      setSelected(report);
      setMessage("学情报告已生成");
      await loadReports();
      setSelected(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成报告失败");
    } finally {
      setLoading(false);
    }
  }

  const distribution = selected?.payload.error_type_distribution ?? {};
  const maxCount = Math.max(1, ...Object.values(distribution));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">学情分析</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          班级管理 + 基于批改诊断数据生成班级学情报告（粗版统计错误类型分布与薄弱考点）。
        </p>
      </div>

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
          <h2 className="mb-4 text-base font-semibold text-[#25584B]">班级管理</h2>
          <form onSubmit={handleCreateClass} className="mb-4 flex gap-2">
            <input
              className="flex-1 rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
              placeholder="新建班级名称，如 高一(1)班"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
            />
            <button
              type="submit"
              className="rounded-xl bg-[#5a9e8e] px-4 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e]"
            >
              创建
            </button>
          </form>

          <div className="mb-4 flex flex-wrap gap-2">
            {classes.length === 0 ? (
              <p className="text-sm text-[#7A9A92]">暂无班级，请先创建。</p>
            ) : (
              classes.map((cls) => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => setActiveClassId(cls.id)}
                  className={`rounded-xl border px-3 py-1.5 text-sm ${
                    activeClassId === cls.id
                      ? "border-[#5a9e8e] bg-[#e8f5f1] text-[#25584B]"
                      : "border-[#d9e5e0] text-[#3A6B5E] hover:bg-[#f5f7f3]"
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
                  className="flex-1 rounded-xl border border-[#d9e5e0] px-3 py-2 text-sm outline-none focus:border-[#5a9e8e]"
                  placeholder="输入学生注册邮箱添加成员"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                />
                <button
                  type="submit"
                  className="rounded-xl border border-[#d9e5e0] px-4 py-2 text-sm text-[#3A6B5E] hover:bg-[#f5f7f3]"
                >
                  添加
                </button>
              </form>
              {members.length === 0 ? (
                <p className="text-sm text-[#7A9A92]">该班级暂无学生。</p>
              ) : (
                <ul className="space-y-1 text-sm text-[#3A6B5E]">
                  {members.map((m) => (
                    <li key={m.id} className="rounded-lg bg-[#f8fbf9] px-3 py-2">
                      {m.username ?? "学生"}（{m.email ?? m.student_id}）
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className="rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#25584B]">学情报告</h2>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGenerateReport()}
              className="rounded-xl bg-[#5a9e8e] px-4 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e] disabled:opacity-60"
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
                      ? "border-[#5a9e8e] bg-[#e8f5f1] text-[#25584B]"
                      : "border-[#d9e5e0] text-[#3A6B5E] hover:bg-[#f5f7f3]"
                  }`}
                >
                  {new Date(r.created_at).toLocaleString()}
                </button>
              ))}
            </div>
          )}
          {selected ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl bg-[#f8fbf9] p-3">
                  <p className="text-2xl font-bold text-[#4a8e7e]">
                    {selected.payload.total_submissions ?? 0}
                  </p>
                  <p className="text-xs text-[#7A9A92]">提交总数</p>
                </div>
                <div className="rounded-xl bg-[#f8fbf9] p-3">
                  <p className="text-2xl font-bold text-[#4a8e7e]">
                    {selected.payload.diagnosed_submissions ?? 0}
                  </p>
                  <p className="text-xs text-[#7A9A92]">已诊断</p>
                </div>
                <div className="rounded-xl bg-[#f8fbf9] p-3">
                  <p className="text-2xl font-bold text-[#4a8e7e]">
                    {selected.payload.notebook_count ?? 0}
                  </p>
                  <p className="text-xs text-[#7A9A92]">错题本条目</p>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-medium text-[#25584B]">错误类型分布</h3>
                {Object.keys(distribution).length === 0 ? (
                  <p className="text-sm text-[#7A9A92]">暂无诊断数据。</p>
                ) : (
                  <div className="space-y-2">
                    {Object.entries(distribution).map(([type, count]) => (
                      <div key={type} className="flex items-center gap-3 text-sm">
                        <span className="w-24 shrink-0 text-[#3A6B5E]">{type}</span>
                        <div className="h-3 flex-1 rounded-full bg-[#eef4f1]">
                          <div
                            className="h-3 rounded-full bg-[#5a9e8e]"
                            style={{ width: `${(count / maxCount) * 100}%` }}
                          />
                        </div>
                        <span className="w-8 text-right text-xs text-[#7A9A92]">{count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-sm font-medium text-[#25584B]">薄弱考点</h3>
                {(selected.payload.weak_points ?? []).length === 0 ? (
                  <p className="text-sm text-[#7A9A92]">暂无薄弱考点统计。</p>
                ) : (
                  <ul className="space-y-1 text-sm text-[#3A6B5E]">
                    {(selected.payload.weak_points ?? []).map((item) => (
                      <li key={item.point_code}>
                        {item.point_code}：{item.error_count} 次错误
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#7A9A92]">点击「生成学情报告」查看统计结果。</p>
          )}
        </section>
      </div>
    </div>
  );
}
