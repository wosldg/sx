"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  BookOpen,
  FileText,
  Layers,
  Target,
  TriangleAlert,
  UploadCloud,
  Users,
} from "lucide-react";

import type { EChartsOption } from "echarts";

import * as wbApi from "@/lib/api/analyticsWorkbench";
import type {
  KnowledgeStat,
  RawRecord,
  WorkbenchBootstrap,
  WorkbenchReport,
  WorkbenchSetting,
} from "@/lib/api/analyticsWorkbench";
import EChart from "@/components/charts/EChart";
import { GuidedEmpty, KpiCard } from "@/components/common/workspace";

import {
  allPeriods,
  computeComparison,
  computeKnowledge,
  computeProfiles,
  fmt,
  nowLabel,
  parseImportRows,
  scopeDataForClass,
  settingForClass,
  type KnowledgeRow,
} from "./analyticsWorkbenchUtils";

type TabId = "overview" | "import" | "mastery" | "profile" | "tier" | "report" | "settings";
type SettingDraft = Omit<WorkbenchSetting, "id">;

const TABS: Array<{ id: TabId; label: string; desc: string }> = [
  { id: "overview", label: "学情总览", desc: "关键指标、知识点掌握度与分层占比一屏看清" },
  { id: "import", label: "数据导入", desc: "成绩 / 作业录入与批量导入" },
  { id: "mastery", label: "掌握度排行", desc: "按知识点统计班级掌握度与薄弱排行" },
  { id: "profile", label: "学业画像", desc: "个人综合表现与薄弱点" },
  { id: "tier", label: "分层与补讲", desc: "分层教学动作与补讲建议" },
  { id: "report", label: "对比与报告", desc: "下次考核改善对比与学情报告" },
  { id: "settings", label: "个人设置", desc: "署名、班级、期次与阈值" },
];

const LEVEL_COLOR: Record<KnowledgeRow["level"], string> = {
  薄弱: "#C4463E",
  关注: "#D9A05B",
  良好: "#6E9BD4",
  优秀: "#2B527F",
};

interface SharedProps {
  data: WorkbenchBootstrap;
  setting: SettingDraft;
  curPeriod: string;
  prevPeriod: string;
  setCurPeriod: (v: string) => void;
  setPrevPeriod: (v: string) => void;
  busy: boolean;
  mutate: (fn: () => Promise<unknown>, okMsg: string) => Promise<void>;
  notify: (msg: string, isError?: boolean) => void;
}

function Card({ title, subtitle, right, children }: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel p-5 md:p-6">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="type-section text-[#2B527F]">{title}</h2>
          {subtitle && <p className="mt-1 text-xs text-[#5B7496]">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Delta({ v }: { v: number | null }) {
  if (v === null) return <span className="text-xs text-[#5B7496]">—</span>;
  const up = v >= 0;
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${up ? "bg-[#EAF1FB] text-[#2B527F]" : "bg-[#FBECEA] text-[#C4463E]"}`}>
      {up ? "+" : ""}{fmt(v)}%
    </span>
  );
}

function Progress({ value, color = "bg-[#3E72BE]" }: { value: number; color?: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EDF3FA]">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function levelColor(level: string): string {
  if (level === "薄弱") return "bg-[#FBECEA] text-[#C4463E]";
  if (level === "关注") return "bg-[#F5E7D3] text-[#A66A12]";
  if (level === "优秀") return "bg-[#EAE4F5] text-[#7B5EA7]";
  return "bg-[#EAF1FB] text-[#2B527F]";
}

function OverviewTab({
  data,
  setting,
  curPeriod,
  prevPeriod,
  onJump,
}: SharedProps & { onJump: (tab: TabId) => void }) {
  const rows = useMemo(
    () => computeKnowledge(data, curPeriod, prevPeriod, setting),
    [data, curPeriod, prevPeriod, setting],
  );
  const profiles = useMemo(
    () => computeProfiles(data, curPeriod, prevPeriod, setting, rows),
    [data, curPeriod, prevPeriod, setting, rows],
  );
  const comparison = useMemo(
    () => computeComparison(data, curPeriod, prevPeriod, setting),
    [data, curPeriod, prevPeriod, setting],
  );

  const avgMastery = rows.length
    ? rows.reduce((sum, r) => sum + r.mastery, 0) / rows.length
    : null;
  const tierMeta: Array<{ level: KnowledgeRow["level"]; label: string }> = [
    { level: "优秀", label: "优秀" },
    { level: "良好", label: "良好" },
    { level: "关注", label: "关注" },
    { level: "薄弱", label: "薄弱" },
  ];
  const tierCounts = tierMeta.map((t) => ({
    label: t.label,
    value: rows.filter((r) => r.level === t.level).length,
    color: LEVEL_COLOR[t.level],
  }));
  const weakRows = rows.filter((r) => r.level === "薄弱");

  if (rows.length === 0) {
    const hasRecords = data.records.length > 0;
    return (
      <GuidedEmpty
        icon={<BarChart3 size={20} />}
        title={hasRecords ? "已有记录，还没有可统计的成绩" : "把成绩导进来，学情就看出来了"}
        description={
          hasRecords
            ? "当前期次还没有「成绩」类型的记录。补录成绩后，系统会自动汇总知识点掌握度、分层占比和补讲建议。"
            : "这里不放示例数字：导入真实成绩或作业记录后，下面四步会产出可下钻的班级学情。"
        }
        steps={[
          {
            icon: <UploadCloud size={18} />,
            title: "录入或导入",
            description: "按学生逐条录入，或一次粘贴多行 CSV / TSV 成绩。",
          },
          {
            icon: <Target size={18} />,
            title: "汇总掌握度",
            description: "按知识点计算得分率，并对比上一期次的变化。",
          },
          {
            icon: <Layers size={18} />,
            title: "分层与补讲",
            description: "自动分出拓展、巩固、补基础三层，给出补讲优先级。",
          },
          {
            icon: <FileText size={18} />,
            title: "对比出报告",
            description: "生成可复用的班级学情报告，跟踪改善与退步。",
          },
        ]}
        primary={{ label: "去导入数据", onClick: () => onJump("import") }}
        tip="数据仅保存在当前班级的线上数据表中"
      />
    );
  }

  /* 1. 知识点掌握度：越低越靠上，直接标出薄弱点 */
  const barRows = rows.slice(0, 12);
  const barOption: EChartsOption = {
    grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => `${v}%` },
    xAxis: {
      type: "value",
      max: 100,
      splitLine: { lineStyle: { color: "#EDF3FA" } },
      axisLabel: { formatter: "{value}%" },
    },
    yAxis: {
      type: "category",
      data: barRows.map((r) => r.knowledge_name),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: "#5B7496", width: 108, overflow: "truncate" },
    },
    series: [
      {
        type: "bar",
        barWidth: 12,
        data: barRows.map((r) => ({
          value: Number(r.mastery.toFixed(1)),
          itemStyle: { color: LEVEL_COLOR[r.level], borderRadius: [0, 6, 6, 0] },
        })),
        label: {
          show: true,
          position: "right",
          formatter: "{c}%",
          fontSize: 11,
          color: "#5B7496",
        },
      },
    ],
  };

  /* 2. 分层占比：真实数量切分 */
  const pieOption: EChartsOption = {
    tooltip: { trigger: "item", formatter: "{b}：{c} 个（{d}%）" },
    series: [
      {
        type: "pie",
        radius: ["62%", "84%"],
        center: ["50%", "50%"],
        avoidLabelOverlap: true,
        label: { show: false },
        labelLine: { show: false },
        itemStyle: { borderColor: "#FFFFFF", borderWidth: 2 },
        data: tierCounts
          .filter((t) => t.value > 0)
          .map((t) => ({ name: t.label, value: t.value, itemStyle: { color: t.color } })),
      },
    ],
  };

  /* 3. 两期变化：只在存在可比数据时出现 */
  const deltaRows = rows
    .filter((r) => r.delta !== null)
    .sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0))
    .slice(0, 8);
  const deltaOption: EChartsOption = {
    grid: { left: 8, right: 48, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => `${Number(v) > 0 ? "+" : ""}${v}%` },
    xAxis: {
      type: "value",
      splitLine: { lineStyle: { color: "#EDF3FA" } },
      axisLabel: { formatter: (v: number) => `${v > 0 ? "+" : ""}${v}%` },
    },
    yAxis: {
      type: "category",
      data: deltaRows.map((r) => r.knowledge_name),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: "#5B7496", width: 108, overflow: "truncate" },
    },
    series: [
      {
        type: "bar",
        barWidth: 12,
        data: deltaRows.map((r) => ({
          value: Number((r.delta ?? 0).toFixed(1)),
          itemStyle: {
            color: (r.delta ?? 0) >= 0 ? "#3E72BE" : "#C4463E",
            borderRadius: [6, 6, 6, 6],
          },
        })),
        label: {
          show: true,
          position: "right",
          formatter: (p: { value?: unknown }) => {
            const v = Number(p.value ?? 0);
            return `${v > 0 ? "+" : ""}${v}%`;
          },
          fontSize: 11,
          color: "#5B7496",
        },
      },
    ],
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="班级平均得分率"
          value={comparison.classAvg !== null ? Number(comparison.classAvg.toFixed(1)) : "—"}
          unit={comparison.classAvg !== null ? "%" : undefined}
          decimals={1}
          icon={<Users size={15} />}
          hint={`本期有成绩记录的学生 ${profiles.length} 人`}
          delta={
            comparison.improvement !== null
              ? { value: comparison.improvement, suffix: "%", label: "较上期" }
              : null
          }
        />
        <KpiCard
          label="知识点掌握度均值"
          value={avgMastery !== null ? Number(avgMastery.toFixed(1)) : "—"}
          unit={avgMastery !== null ? "%" : undefined}
          decimals={1}
          icon={<BookOpen size={15} />}
          hint={`共统计 ${rows.length} 个知识点`}
        />
        <KpiCard
          label="薄弱知识点"
          value={weakRows.length}
          unit="个"
          icon={<TriangleAlert size={15} />}
          tone={weakRows.length > 0 ? "warning" : "default"}
          hint={`掌握度低于 ${setting.weak_line}% 计为薄弱`}
        />
        <KpiCard
          label="薄弱线"
          value={setting.weak_line}
          unit="%"
          icon={<Target size={15} />}
          hint={`关注线 ${setting.watch_line}% · 优秀线 ${setting.extend_line}%`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card
          title="知识点掌握度"
          subtitle={`按「${curPeriod || "当前期次"}」成绩得分率计算，越低越靠上，最多显示 12 个`}
        >
          <EChart option={barOption} height={Math.min(360, Math.max(220, barRows.length * 30 + 32))} />
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#5B7496]">
            {tierMeta.map((t) => (
              <span key={t.level} className="inline-flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-sm" style={{ backgroundColor: LEVEL_COLOR[t.level] }} aria-hidden="true" />
                {t.label}
              </span>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="掌握度分层" subtitle="按个人设置中的薄弱 / 关注 / 优秀阈值划分">
            <div className="grid items-center gap-4 sm:grid-cols-[168px_1fr]">
              <div className="relative mx-auto h-[168px] w-[168px]">
                <EChart option={pieOption} height={168} />
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-semibold leading-none tabular-nums text-[#2B527F]">
                    {rows.length}
                  </span>
                  <span className="mt-1 text-xs text-[#5B7496]">知识点</span>
                </div>
              </div>
              <ul className="space-y-2">
                {tierCounts.map((t) => (
                  <li key={t.label} className="flex items-center gap-2 text-sm">
                    <i className="h-2 w-2 rounded-sm" style={{ backgroundColor: t.color }} aria-hidden="true" />
                    <span className="text-[#5B7496]">{t.label}</span>
                    <span className="ml-auto font-semibold tabular-nums text-[#2B527F]">{t.value}</span>
                    <span className="w-10 text-right text-xs tabular-nums text-[#8AA0BC]">
                      {rows.length ? Math.round((t.value / rows.length) * 100) : 0}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          {weakRows.length > 0 && (
            <Card
              title="优先补讲"
              subtitle="掌握度最低的薄弱知识点"
              right={
                <button
                  type="button"
                  onClick={() => onJump("tier")}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#335FA3] transition-colors hover:bg-[#EAF1FB]"
                >
                  查看补讲建议
                </button>
              }
            >
              <ol className="space-y-3">
                {weakRows.slice(0, 3).map((r) => (
                  <li key={r.knowledge_name} className="flex gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FBECEA] text-xs font-semibold tabular-nums text-[#C4463E]">
                      {Math.round(r.mastery)}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#2B527F]">{r.knowledge_name}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[#5B7496]">
                        {r.stat?.remedy_advice?.trim() || `掌握度 ${fmt(r.mastery)}%，建议安排一次针对性补讲与变式过关。`}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
      </div>

      {deltaRows.length > 0 && (
        <Card
          title="两期变化"
          subtitle={`「${prevPeriod || "上期"}」→「${curPeriod || "当前期次"}」变化最明显的知识点`}
        >
          <EChart option={deltaOption} height={Math.min(340, Math.max(200, deltaRows.length * 32 + 32))} />
        </Card>
      )}
    </div>
  );
}

function Select({ value, onChange, options, className = "", disabled = false }: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={`rounded-xl border border-[#E1EAF6] bg-white px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE] ${className}`}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function DataImportTab({ data, setting, curPeriod, mutate, notify, busy }: SharedProps) {
  const [form, setForm] = useState<Record<string, string>>({
    period: curPeriod || "2026秋·期中考试",
    data_type: "成绩",
    student_name: "",
    class_name: setting.class_name,
    knowledge_name: "",
    theme: "",
    score_rate: "",
    note: "",
    source: "手工",
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [csvText, setCsvText] = useState("");
  const [filterPeriod, setFilterPeriod] = useState("全部");
  const [filterType, setFilterType] = useState("全部");
  const [keyword, setKeyword] = useState("");

  const periods = useMemo(() => ["全部", ...allPeriods(data, setting)], [data, setting]);
  const rows = useMemo(() => {
    return data.records.filter((r) => {
      if (filterPeriod !== "全部" && r.period !== filterPeriod) return false;
      if (filterType !== "全部" && r.data_type !== filterType) return false;
      if (keyword.trim()) {
        const q = keyword.trim().toLowerCase();
        return [r.student_name, r.knowledge_name, r.note, r.period]
          .some((v) => (v || "").toLowerCase().includes(q));
      }
      return true;
    }).slice().reverse();
  }, [data.records, filterPeriod, filterType, keyword]);

  function resetForm() {
    setEditingId(null);
    setForm({
      period: curPeriod || "2026秋·期中考试",
      data_type: "成绩",
      student_name: "",
      class_name: setting.class_name,
      knowledge_name: "",
      theme: "",
      score_rate: "",
      note: "",
      source: "手工",
    });
  }

  function loadEdit(r: RawRecord) {
    setEditingId(r.id);
    setForm({
      period: r.period,
      data_type: r.data_type === "出勤" ? "成绩" : r.data_type,
      student_name: r.student_name,
      class_name: r.class_name,
      knowledge_name: r.knowledge_name,
      theme: r.theme,
      score_rate: r.score_rate === null ? "" : String(r.score_rate),
      note: r.note,
      source: r.source,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    if (!form.student_name.trim()) {
      notify("请填写学生姓名", true);
      return;
    }
    const payload = {
      period: form.period,
      data_type: form.data_type,
      student_name: form.student_name.trim(),
      class_name: form.class_name,
      knowledge_name: form.knowledge_name.trim(),
      theme: form.theme.trim(),
      score_rate: form.score_rate === "" ? null : Number(form.score_rate),
      note: form.note,
      source: form.source,
      recorded_at: nowLabel(),
    };
    if (editingId) {
      await mutate(() => wbApi.updateWorkbenchItem("records", editingId, payload), "记录已更新并写回线上表");
      resetForm();
    } else {
      await mutate(() => wbApi.createWorkbenchItems("records", payload), "记录已新增并写回线上表");
      setForm((f) => ({ ...f, student_name: "", note: "", score_rate: "" }));
    }
  }

  async function submitCsv() {
    const parsed = parseImportRows(csvText);
    if (!parsed.length) {
      notify("请粘贴至少两行 CSV/TSV 数据（含表头）", true);
      return;
    }
    const fallbackClass = setting.class_name;
    const rowsToImport = parsed.map((r) => ({
      ...r,
      class_name: String(r.class_name ?? "").trim() || fallbackClass,
    }));
    await mutate(
      () => wbApi.createWorkbenchItems("records", rowsToImport),
      `已批量导入 ${rowsToImport.length} 条并写回线上表`,
    );
    setCsvText("");
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title={editingId ? "编辑记录" : "单条录入"}
          subtitle="成绩 / 作业均可录入，仅「学生姓名」必填；保存即时写回线上数据库"
          right={editingId ? (
            <button type="button" onClick={resetForm} className="rounded-xl border border-[#E1EAF6] px-3 py-1.5 text-xs text-[#2C3E50] hover:bg-[#F7FAFE]">
              取消编辑
            </button>
          ) : undefined}
        >
          <form onSubmit={submitForm} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-[#5B7496]">期次（选填）
                <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                  value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })} />
              </label>
              <label className="text-xs text-[#5B7496]">数据类型（选填）
                <Select className="mt-1 w-full" value={form.data_type}
                  onChange={(v) => setForm({ ...form, data_type: v })}
                  options={["成绩", "作业"].map((v) => ({ value: v, label: v }))} />
              </label>
              <label className="text-xs text-[#5B7496]">学生姓名 <span className="text-[#C4463E]">*</span>
                <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                  value={form.student_name} onChange={(e) => setForm({ ...form, student_name: e.target.value })} placeholder="如 张睿" />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-[#5B7496]">知识点（选填）
                <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                  value={form.knowledge_name} onChange={(e) => setForm({ ...form, knowledge_name: e.target.value })} placeholder="导数与单调性" />
              </label>
              <label className="text-xs text-[#5B7496]">主题（选填）
                <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                  value={form.theme} onChange={(e) => setForm({ ...form, theme: e.target.value })} placeholder="T1 函数" />
              </label>
              <label className="text-xs text-[#5B7496]">得分率 %（选填）
                <input type="number" min={0} max={100} className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                  value={form.score_rate} onChange={(e) => setForm({ ...form, score_rate: e.target.value })} />
              </label>
            </div>
            <label className="block text-xs text-[#5B7496]">备注
              <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
            <button type="submit" disabled={busy} className="w-full rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white hover:bg-[#335FA3] disabled:opacity-60">
              {editingId ? "保存修改" : "新增并同步"}
            </button>
          </form>
        </Card>

        <Card title="批量导入" subtitle="支持从 Excel 复制粘贴 CSV / TSV，首行为表头">
          <div className="space-y-3">
            <p className="rounded-xl bg-[#F7FAFE] px-3 py-2 text-xs leading-5 text-[#5B7496]">
              表头示例：<code>期次,数据类型,学生姓名,知识点,主题,得分率,备注</code><br />
              数据类型支持「成绩 / 作业」；按「知识点」名称汇总掌握度，无需填写编码。
            </p>
            <textarea
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={"期次,数据类型,学生姓名,知识点,主题,得分率\n2026秋·期末考试,成绩,张睿,导数与单调性,T1 函数,82"}
              className="w-full rounded-xl border border-[#E1EAF6] px-3 py-2 font-mono text-xs text-[#2C3E50] outline-none focus:border-[#3E72BE]"
            />
            <button type="button" disabled={busy} onClick={() => void submitCsv()}
              className="w-full rounded-xl border border-[#3E72BE] bg-[#EAF1FB] px-4 py-2 text-sm font-medium text-[#2B527F] hover:bg-[#CFE0F5] disabled:opacity-60">
              批量导入并同步
            </button>
          </div>
        </Card>
      </div>

      <Card
        title={`在线记录（${rows.length} / ${data.records.length}）`}
        subtitle="所有修改即时写回线上表；仅展示本人录入 / 导入的真实数据"
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={filterPeriod} onChange={setFilterPeriod} options={periods.map((p) => ({ value: p, label: p }))} />
            <Select value={filterType} onChange={setFilterType} options={["全部", "成绩", "作业"].map((v) => ({ value: v, label: v }))} />
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="搜索学生 / 知识点"
              className="w-40 rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
          </div>
        }
      >
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-[#F7FAFE] text-xs text-[#5B7496]">
              <tr>
                <th className="px-3 py-2 font-medium">期次</th>
                <th className="px-3 py-2 font-medium">类型</th>
                <th className="px-3 py-2 font-medium">学生</th>
                <th className="px-3 py-2 font-medium">知识点</th>
                <th className="px-3 py-2 font-medium">得分率</th>
                <th className="px-3 py-2 font-medium">来源</th>
                <th className="px-3 py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 200).map((r) => (
                <tr key={r.id} className="border-b border-[#EDF3FA] last:border-0 hover:bg-[#F7FAFE]">
                  <td className="px-3 py-2 text-xs text-[#5B7496]">{r.period}</td>
                  <td className="px-3 py-2 text-[#2C3E50]">{r.data_type}</td>
                  <td className="px-3 py-2 text-[#2B527F]">{r.student_name}</td>
                  <td className="px-3 py-2 text-[#2C3E50]">{r.knowledge_name || "—"}</td>
                  <td className="px-3 py-2 text-[#2C3E50]">{r.score_rate === null ? "—" : `${fmt(r.score_rate, 0)}%`}</td>
                  <td className="px-3 py-2"><span className="rounded-full bg-[#EAF1FB] px-2 py-0.5 text-xs text-[#2B527F]">{r.source}</span></td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2 text-xs">
                      <button type="button" onClick={() => loadEdit(r)} className="text-[#3E72BE] hover:underline">编辑</button>
                      <button type="button" disabled={busy}
                        onClick={() => void mutate(() => wbApi.deleteWorkbenchItem("records", r.id), "记录已删除并同步")}
                        className="text-[#C4463E] hover:underline disabled:opacity-50">删除</button>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-sm text-[#5B7496]">暂无符合条件的记录，可通过上方表单或批量导入添加。</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function MasteryTab({ data, setting, curPeriod, prevPeriod, mutate, busy }: SharedProps) {
  const rows = useMemo(
    () => computeKnowledge(data, curPeriod, prevPeriod, setting),
    [data, curPeriod, prevPeriod, setting],
  );
  const weakest = rows.filter((r) => r.mastery < setting.weak_line);
  const watch = rows.filter((r) => r.mastery >= setting.weak_line && r.mastery < setting.watch_line);

  async function saveThreshold(field: "weak_line" | "watch_line", value: number) {
    const patch = { [field]: value };
    await mutate(
      () => (data.settings[0]
        ? wbApi.updateWorkbenchItem("settings", data.settings[0].id, patch)
        : wbApi.createWorkbenchItems("settings", { ...setting, ...patch })),
      "阈值已保存并同步",
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="知识点总数" subtitle={curPeriod}>{rows.length} 个考点</Card>
        <Card title="薄弱考点" subtitle={`低于 ${setting.weak_line}%`}>
          <span className="text-2xl font-bold text-[#C4463E]">{weakest.length}</span>
        </Card>
        <Card title="需关注考点" subtitle={`${setting.weak_line}% ~ ${setting.watch_line}%`}>
          <span className="text-2xl font-bold text-[#A66A12]">{watch.length}</span>
        </Card>
      </div>

      <Card
        title="薄弱知识点排行（升序）"
        subtitle="按原始成绩记录实时聚合，新增/修改成绩后立即更新"
        right={
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B7496]">
            <label>薄弱线 <input type="range" min={30} max={85} value={setting.weak_line}
              disabled={busy}
              onChange={(e) => void saveThreshold("weak_line", Number(e.target.value))} className="w-24 accent-[#3E72BE]" />
              <b className="text-[#2B527F]">{setting.weak_line}%</b></label>
            <label>关注线 <input type="range" min={45} max={95} value={setting.watch_line}
              disabled={busy}
              onChange={(e) => void saveThreshold("watch_line", Number(e.target.value))} className="w-24 accent-[#3E72BE]" />
              <b className="text-[#2B527F]">{setting.watch_line}%</b></label>
          </div>
        }
      >
        <div className="space-y-3">
          {rows.map((r, idx) => (
            <div key={r.knowledge_name} className="rounded-xl border border-[#EDF3FA] bg-[#F7FAFE] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="w-6 text-xs font-semibold text-[#5B7496]">#{idx + 1}</span>
                  <span className="font-medium text-[#2B527F]">{r.knowledge_name}</span>
                  <span className="text-xs text-[#5B7496]">{r.theme || "未分类主题"}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${levelColor(r.level)}`}>{r.level}</span>
                  <span className="font-semibold text-[#2B527F]">{fmt(r.mastery, 1)}%</span>
                  {r.prev !== null && <span className="text-xs text-[#5B7496]">上次 {fmt(r.prev, 1)}%</span>}
                  <Delta v={r.delta} />
                </div>
              </div>
              <Progress value={r.mastery} color={r.mastery < setting.weak_line ? "bg-[#D98B5F]" : "bg-[#3E72BE]"} />
            </div>
          ))}
          {rows.length === 0 && <p className="py-8 text-center text-sm text-[#5B7496]">本期暂无成绩数据，请先在「数据导入」录入。</p>}
        </div>
      </Card>
    </div>
  );
}

function ProfileTab({ data, setting, curPeriod, prevPeriod }: SharedProps) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => computeKnowledge(data, curPeriod, prevPeriod, setting), [data, curPeriod, prevPeriod, setting]);
  const profiles = useMemo(
    () => computeProfiles(data, curPeriod, prevPeriod, setting, rows),
    [data, curPeriod, prevPeriod, setting, rows],
  );
  const visible = profiles.filter((p) => !query.trim() || p.student_name.includes(query.trim()));

  return (
    <Card
      title="个人学业画像"
      subtitle={`${curPeriod} · 按学生实时汇总成绩与薄弱知识点`}
      right={
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索学生姓名"
          className="w-48 rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((p) => (
          <div key={p.student_name} className="rounded-2xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#2B527F]">{p.student_name}</h3>
                <p className="text-xs text-[#5B7496]">{setting.class_name} · {p.tier}</p>
              </div>
              <div className="text-right">
                <p className="text-xl font-bold text-[#335FA3]">{fmt(p.avg, 1)}%</p>
                <Delta v={p.delta} />
              </div>
            </div>
            <div className="mb-3 space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#5B7496]">
                <span className="w-14">综合得分</span>
                <div className="flex-1"><Progress value={p.avg} /></div>
              </div>
            </div>
            <p className="mb-1 text-xs text-[#5B7496]">薄弱知识点：{p.weak_points.length ? p.weak_points.join("、") : "暂无低于薄弱线的考点"}</p>
            <p className="rounded-xl bg-white px-3 py-2 text-xs leading-5 text-[#2C3E50]">建议：{p.advice}</p>
          </div>
        ))}
        {visible.length === 0 && <p className="col-span-full py-8 text-center text-sm text-[#5B7496]">暂无学生画像数据。</p>}
      </div>
    </Card>
  );
}

function TierRemedyTab({ data, setting, curPeriod, prevPeriod, mutate, busy }: SharedProps) {
  const rows = useMemo(() => computeKnowledge(data, curPeriod, prevPeriod, setting), [data, curPeriod, prevPeriod, setting]);
  const profiles = useMemo(
    () => computeProfiles(data, curPeriod, prevPeriod, setting, rows),
    [data, curPeriod, prevPeriod, setting, rows],
  );
  const [adviceDraft, setAdviceDraft] = useState<Record<string, string>>({});

  const tiers: Array<{ name: "拓展层" | "巩固层" | "补基础层"; line: string; action: string; color: string }> = [
    { name: "拓展层", line: `≥ ${setting.extend_line}%`, action: "布置综合压轴与探究题，组织小组互助讲评，推荐错题二次变式", color: "bg-[#EAE4F5] text-[#7B5EA7]" },
    { name: "巩固层", line: `${setting.basic_line}% ~ ${setting.extend_line}%`, action: "按薄弱考点做变式训练与限时小测，每两周复测一次掌握度", color: "bg-[#EAF1FB] text-[#2B527F]" },
    { name: "补基础层", line: `< ${setting.basic_line}%`, action: "概念回炉 + 例题板书示范 + 课后答疑，优先安排对应考点补讲", color: "bg-[#F5E7D3] text-[#A66A12]" },
  ];

  async function saveThreshold(field: "extend_line" | "basic_line", value: number) {
    const patch = { [field]: value };
    await mutate(
      () => (data.settings[0]
        ? wbApi.updateWorkbenchItem("settings", data.settings[0].id, patch)
        : wbApi.createWorkbenchItems("settings", { ...setting, ...patch })),
      "分层线已保存并同步",
    );
  }

  async function saveRemedy(stat: KnowledgeStat | undefined, row: (typeof rows)[number]) {
    const advice = adviceDraft[row.knowledge_name] ?? stat?.remedy_advice ?? "按「概念回炉 → 例题示范 → 变式过关」三步补讲";
    const status = stat?.remedy_status ?? (row.mastery < setting.weak_line ? "待补讲" : "已完成");
    const payload = {
      period: curPeriod,
      class_name: setting.class_name,
      knowledge_name: row.knowledge_name,
      theme: row.theme,
      mastery: row.mastery,
      prev_mastery: row.prev,
      delta: row.delta,
      weak_level: row.level,
      remedy_advice: advice,
      remedy_status: status,
      source: "手工",
      updated_label: nowLabel(),
    };
    if (stat) {
      await mutate(() => wbApi.updateWorkbenchItem("knowledge", stat.id, payload), "补讲安排已更新并写回线上表");
    } else {
      await mutate(() => wbApi.createWorkbenchItems("knowledge", payload), "补讲安排已创建并写回线上表");
    }
  }

  async function changeStatus(stat: KnowledgeStat, status: string) {
    await mutate(() => wbApi.updateWorkbenchItem("knowledge", stat.id, { remedy_status: status }), "补讲状态已同步");
  }

  const remedyRows = rows.filter((r) => r.mastery < setting.watch_line);

  return (
    <div className="space-y-6">
      <Card
        title="分层教学建议"
        subtitle="分层线可调，调整即时写回个人设置并重新分层"
        right={
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#5B7496]">
            <label>拓展线 <input type="range" min={70} max={98} value={setting.extend_line} disabled={busy}
              onChange={(e) => void saveThreshold("extend_line", Number(e.target.value))} className="w-24 accent-[#3E72BE]" />
              <b className="text-[#2B527F]">{setting.extend_line}%</b></label>
            <label>基础线 <input type="range" min={30} max={80} value={setting.basic_line} disabled={busy}
              onChange={(e) => void saveThreshold("basic_line", Number(e.target.value))} className="w-24 accent-[#3E72BE]" />
              <b className="text-[#2B527F]">{setting.basic_line}%</b></label>
          </div>
        }
      >
        <div className="grid gap-4 lg:grid-cols-3">
          {tiers.map((t) => {
            const members = profiles.filter((p) => p.tier === t.name);
            return (
              <div key={t.name} className="rounded-2xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${t.color}`}>{t.name}</span>
                  <span className="text-xs text-[#5B7496]">{t.line} · {members.length} 人</span>
                </div>
                <p className="mb-3 text-xs leading-5 text-[#5B7496]">{t.action}</p>
                <div className="space-y-1 text-sm text-[#2C3E50]">
                  {members.map((m) => (
                    <div key={m.student_name} className="flex justify-between rounded-lg bg-white px-2.5 py-1.5">
                      <span>{m.student_name}</span><span className="text-xs text-[#5B7496]">{fmt(m.avg, 1)}%</span>
                    </div>
                  ))}
                  {members.length === 0 && <p className="text-xs text-[#5B7496]">暂无学生</p>}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card title="补讲建议与进度" subtitle="按薄弱/关注考点给出补讲动作，建议与状态可直接编辑并写回线上表">
        <div className="overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-[#5B7496]">
              <tr>
                <th className="px-3 py-2 font-medium">知识点</th>
                <th className="px-3 py-2 font-medium">掌握度</th>
                <th className="px-3 py-2 font-medium">补讲建议</th>
                <th className="px-3 py-2 font-medium">状态</th>
                <th className="px-3 py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {remedyRows.map((r) => {
                const stat = r.stat;
                return (
                  <tr key={r.knowledge_name} className="border-b border-[#EDF3FA] last:border-0 align-top">
                    <td className="px-3 py-3">
                      <p className="font-medium text-[#2B527F]">{r.knowledge_name}</p>
                      <p className="text-xs text-[#5B7496]">{r.theme || "未分类主题"}</p>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs ${levelColor(r.level)}`}>{r.level}</span>
                      <p className="mt-1 text-xs text-[#5B7496]">{fmt(r.mastery, 1)}% <Delta v={r.delta} /></p>
                    </td>
                    <td className="px-3 py-3">
                      <textarea rows={2} value={adviceDraft[r.knowledge_name] ?? stat?.remedy_advice ?? ""}
                        onChange={(e) => setAdviceDraft({ ...adviceDraft, [r.knowledge_name]: e.target.value })}
                        placeholder="输入补讲步骤与配套练习"
                        className="w-full min-w-[260px] rounded-xl border border-[#E1EAF6] px-2.5 py-1.5 text-xs text-[#2C3E50] outline-none focus:border-[#3E72BE]" />
                    </td>
                    <td className="px-3 py-3">
                      {stat ? (
                        <Select value={stat.remedy_status} disabled={busy}
                          onChange={(v) => void changeStatus(stat, v)}
                          options={["待补讲", "已安排", "已完成"].map((v) => ({ value: v, label: v }))} />
                      ) : (
                        <span className="text-xs text-[#5B7496]">待补讲</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <button type="button" disabled={busy} onClick={() => void saveRemedy(stat, r)}
                        className="rounded-xl bg-[#3E72BE] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#335FA3] disabled:opacity-60">
                        保存
                      </button>
                    </td>
                  </tr>
                );
              })}
              {remedyRows.length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-sm text-[#5B7496]">当前期次无薄弱或关注考点。</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function CompareReportTab({ data, setting, curPeriod, prevPeriod, mutate, busy, notify }: SharedProps) {
  const [editReportId, setEditReportId] = useState<string | null>(null);
  const [bodyDraft, setBodyDraft] = useState("");
  const cmp = useMemo(
    () => computeComparison(data, curPeriod, prevPeriod, setting),
    [data, curPeriod, prevPeriod, setting],
  );
  const tierSummary = useMemo(() => {
    const counts = { 拓展层: 0, 巩固层: 0, 补基础层: 0 };
    cmp.profiles.forEach((p) => { counts[p.tier] += 1; });
    return `拓展层 ${counts.拓展层} 人 / 巩固层 ${counts.巩固层} 人 / 补基础层 ${counts.补基础层} 人`;
  }, [cmp.profiles]);

  function buildReportText(): string {
    const weak = cmp.knowledgeRows.filter((k) => k.mastery < setting.weak_line);
    return [
      `一、总体概况：${curPeriod} 共 ${cmp.profiles.length} 名学生有成绩记录，班级综合得分率 ${fmt(cmp.classAvg, 1)}%` +
        (cmp.improvement === null ? "（首次考核，暂无可比上期）。" : `，较 ${prevPeriod} ${cmp.improvement >= 0 ? "提升" : "下降"} ${fmt(Math.abs(cmp.improvement), 1)} 个百分点。`),
      `二、薄弱知识点排行（低于 ${setting.weak_line}%）：` +
        (weak.length ? weak.map((k) => `${k.knowledge_name}（${fmt(k.mastery, 1)}%）`).join("、") : "无") + "。",
      `三、改善情况：改善考点 ${cmp.improved.length} 个` +
        (cmp.improved.length ? `（${cmp.improved.slice(0, 3).map((k) => `${k.knowledge_name} +${fmt(k.delta, 1)}%`).join("、")}）` : "") +
        (cmp.regressed.length ? `；退步考点 ${cmp.regressed.length} 个（${cmp.regressed.slice(0, 3).map((k) => `${k.knowledge_name} ${fmt(k.delta, 1)}%`).join("、")}）` : "") + "。",
      `四、分层教学建议：${tierSummary}。拓展层布置综合题，巩固层做变式训练，补基础层概念回炉与课后答疑。`,
      `五、补讲与下次复测：优先安排薄弱知识点专题补讲，下次考核保留同知识点题目追踪改善幅度。`,
    ].join("\n");
  }

  async function generateReport() {
    const payload = {
      title: `学情分析报告 · ${curPeriod}`,
      period: curPeriod,
      compare_period: prevPeriod,
      class_name: setting.class_name,
      class_avg: cmp.classAvg,
      prev_avg: cmp.prevAvg,
      improvement: cmp.improvement,
      weak_count: cmp.knowledgeRows.filter((k) => k.mastery < setting.weak_line).length,
      improved_count: cmp.improved.length,
      tier_summary: tierSummary,
      body: buildReportText(),
      author: setting.teacher_name,
      generated_at: nowLabel(),
      source: "生成",
    };
    await mutate(() => wbApi.createWorkbenchItems("reports", payload), "学情报告已生成并保存到线上表");
  }

  async function saveReportEdit(r: WorkbenchReport) {
    await mutate(() => wbApi.updateWorkbenchItem("reports", r.id, { body: bodyDraft }), "报告正文已更新并同步");
    setEditReportId(null);
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="本期班级均分" subtitle={curPeriod}>
          <span className="text-2xl font-bold text-[#335FA3]">{fmt(cmp.classAvg, 1)}%</span>
        </Card>
        <Card title="较上期变化" subtitle={prevPeriod || "无对比期次"}>
          <span className="text-2xl font-bold text-[#2B527F]">
            {cmp.improvement === null ? "—" : `${cmp.improvement >= 0 ? "+" : ""}${fmt(cmp.improvement, 1)}%`}
          </span>
        </Card>
        <Card title="改善 / 薄弱考点" subtitle={`薄弱线 ${setting.weak_line}%`}>
          <span className="text-2xl font-bold text-[#335FA3]">{cmp.improved.length}</span>
          <span className="ml-2 text-sm text-[#C4463E]">/ {cmp.weakCount}</span>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="知识点改善排行" subtitle={`${prevPeriod} → ${curPeriod}`}>
          <div className="space-y-2">
            {cmp.improved.slice(0, 8).map((k) => (
              <div key={k.knowledge_name} className="flex items-center justify-between rounded-xl bg-[#F7FAFE] px-3 py-2 text-sm">
                <span className="text-[#2B527F]">{k.knowledge_name}</span>
                <span className="text-xs text-[#5B7496]">{fmt(k.prev, 1)}% → {fmt(k.mastery, 1)}%</span>
                <Delta v={k.delta} />
              </div>
            ))}
            {cmp.improved.length === 0 && <p className="py-6 text-center text-sm text-[#5B7496]">暂无可比的两期数据或本期无改善考点。</p>}
          </div>
        </Card>
        <Card title="学生进退步" subtitle={`${prevPeriod} → ${curPeriod}`}>
          <div className="space-y-2">
            {[...cmp.improvedStudents.slice(0, 4), ...cmp.regressedStudents.slice(0, 4)].map((p) => (
              <div key={p.student_name} className="flex items-center justify-between rounded-xl bg-[#F7FAFE] px-3 py-2 text-sm">
                <span className="text-[#2B527F]">{p.student_name}</span>
                <span className="text-xs text-[#5B7496]">{p.tier} · {fmt(p.avg, 1)}%</span>
                <Delta v={p.delta} />
              </div>
            ))}
            {cmp.improvedStudents.length + cmp.regressedStudents.length === 0 && (
              <p className="py-6 text-center text-sm text-[#5B7496]">暂无可比的两期学生数据。</p>
            )}
          </div>
        </Card>
      </div>

      <Card
        title="学情报告"
        subtitle="生成即保存到线上表，可编辑正文、复制或删除"
        right={
          <button type="button" disabled={busy} onClick={() => void generateReport()}
            className="rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white hover:bg-[#335FA3] disabled:opacity-60">
            生成并保存学情报告
          </button>
        }
      >
        <div className="space-y-4">
          {data.reports.slice().reverse().map((r) => (
            <div key={r.id} className="rounded-2xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#2B527F]">{r.title}</h3>
                  <p className="text-xs text-[#5B7496]">
                    {r.period} · 均分 {fmt(r.class_avg, 1)}% · 薄弱 {r.weak_count} 个 · 改善 {r.improved_count} 个 · {r.author} · {r.generated_at}
                  </p>
                </div>
                <div className="flex gap-2 text-xs">
                  <button type="button" onClick={() => { setEditReportId(r.id); setBodyDraft(r.body); }} className="text-[#3E72BE] hover:underline">编辑</button>
                  <button type="button" onClick={() => {
                    void navigator.clipboard?.writeText(r.body).then(() => notify("报告正文已复制"));
                  }} className="text-[#3E72BE] hover:underline">复制</button>
                  <button type="button" disabled={busy}
                    onClick={() => void mutate(() => wbApi.deleteWorkbenchItem("reports", r.id), "报告已删除并同步")}
                    className="text-[#C4463E] hover:underline disabled:opacity-50">删除</button>
                </div>
              </div>
              {editReportId === r.id ? (
                <div className="space-y-2">
                  <textarea rows={9} value={bodyDraft} onChange={(e) => setBodyDraft(e.target.value)}
                    className="w-full rounded-xl border border-[#E1EAF6] bg-white px-3 py-2 text-xs leading-6 text-[#2C3E50] outline-none focus:border-[#3E72BE]" />
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => void saveReportEdit(r)}
                      className="rounded-xl bg-[#3E72BE] px-3 py-1.5 text-xs text-white disabled:opacity-60">保存</button>
                    <button type="button" onClick={() => setEditReportId(null)}
                      className="rounded-xl border border-[#E1EAF6] px-3 py-1.5 text-xs text-[#2C3E50]">取消</button>
                  </div>
                </div>
              ) : (
                <pre className="whitespace-pre-wrap rounded-xl bg-white px-3 py-2 font-sans text-xs leading-6 text-[#2C3E50]">{r.body}</pre>
              )}
            </div>
          ))}
          {data.reports.length === 0 && (
            <p className="py-8 text-center text-sm text-[#5B7496]">暂无报告，点击「生成并保存学情报告」创建。</p>
          )}
        </div>
      </Card>
    </div>
  );
}

function SettingsTab({ data, setting, mutate, busy }: SharedProps) {
  const [draft, setDraft] = useState<SettingDraft>(setting);

  function field<K extends keyof SettingDraft>(key: K, value: SettingDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await mutate(
      () => (data.settings[0]
        ? wbApi.updateWorkbenchItem("settings", data.settings[0].id, draft)
        : wbApi.createWorkbenchItems("settings", draft)),
      "个人设置已保存并同步",
    );
  }

  return (
    <Card title="个人设置" subtitle="独立存表，保存即时生效并同步到所有设备">
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-[#5B7496]">教师署名
            <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
              value={draft.teacher_name} onChange={(e) => field("teacher_name", e.target.value)} />
          </label>
          <label className="text-xs text-[#5B7496]">默认班级
            <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
              value={draft.class_name} onChange={(e) => field("class_name", e.target.value)} />
          </label>
          <label className="text-xs text-[#5B7496]">当前期次
            <input className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
              value={draft.current_period} onChange={(e) => field("current_period", e.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-5">
          {([
            ["compare_period", "对比期次", "text"],
            ["weak_line", "薄弱线 %", "number"],
            ["watch_line", "关注线 %", "number"],
            ["extend_line", "拓展线 %", "number"],
            ["basic_line", "基础线 %", "number"],
          ] as const).map(([key, label, kind]) => (
            <label key={key} className="text-xs text-[#5B7496]">{label}
              <input type={kind} className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]"
                value={draft[key]} onChange={(e) => field(key, (kind === "number" ? Number(e.target.value) : e.target.value) as never)} />
            </label>
          ))}
        </div>
        <label className="block text-xs text-[#5B7496]">个人备注
          <textarea rows={3} value={draft.note} onChange={(e) => field("note", e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#E1EAF6] px-3 py-2 text-sm text-[#2C3E50] outline-none focus:border-[#3E72BE]" />
        </label>
        <button type="submit" disabled={busy} className="rounded-xl bg-[#3E72BE] px-5 py-2 text-sm font-medium text-white hover:bg-[#335FA3] disabled:opacity-60">
          保存设置
        </button>
      </form>
    </Card>
  );
}

export default function AnalyticsWorkbench({ className = "" }: { className?: string }) {
  const [data, setData] = useState<WorkbenchBootstrap>({
    records: [], knowledge: [], reports: [], settings: [],
  });
  const [tab, setTab] = useState<TabId>("overview");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [syncState, setSyncState] = useState<"ok" | "error" | "loading">("loading");
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [curPeriod, setCurPeriod] = useState("");
  const [prevPeriod, setPrevPeriod] = useState("");

  // 只保留当前所选班级的数据；未传班级时保持原样（全部数据按教师维度展示）
  const scoped = useMemo(() => scopeDataForClass(data, className), [data, className]);
  const setting = useMemo(() => settingForClass(data, className), [data, className]);
  const periods = useMemo(() => allPeriods(scoped, setting), [scoped, setting]);

  const notify = useCallback((text: string, error = false) => {
    setNotice({ text, error });
  }, []);

  const load = useCallback(async () => {
    try {
      const fresh = await wbApi.bootstrapWorkbench();
      setData(fresh);
      setSyncState("ok");
      return fresh;
    } catch (e) {
      setSyncState("error");
      throw e;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      load()
        .then((fresh) => {
          if (!alive) return;
          const st = settingForClass(fresh, className);
          const ps = allPeriods(scopeDataForClass(fresh, className), st);
          setCurPeriod(st.current_period || ps[ps.length - 1] || "");
          setPrevPeriod(st.compare_period || ps[ps.length - 2] || "");
        })
        .catch((e) => notify(e instanceof Error ? e.message : "加载线上学情数据失败", true))
        .finally(() => { if (alive) setLoading(false); });
    }, 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [load, notify, className]);

  const mutate = useCallback(async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
      notify(okMsg);
    } catch (e) {
      notify(e instanceof Error ? e.message : "写回线上数据失败", true);
    } finally {
      setBusy(false);
    }
  }, [load, notify]);

  const shared: SharedProps = {
    data: scoped, setting, curPeriod, prevPeriod, setCurPeriod, setPrevPeriod,
    busy, mutate, notify,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 panel px-5 py-4">
        <div>
          <h1 className="type-section text-[#2B527F]">学情数据分析</h1>
          <p className="mt-1 text-xs text-[#5B7496]">
            导入成绩 / 作业 → 知识点掌握度 → 薄弱排行与个人画像 → 分层补讲 → 下次考核对比与报告
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {className && (
            <span className="rounded-full bg-[#EAF1FB] px-3 py-1 text-[#2B527F]">当前班级：{className}</span>
          )}
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${syncState === "ok" ? "bg-[#EAF1FB] text-[#2B527F]" : syncState === "error" ? "bg-[#FBECEA] text-[#C4463E]" : "bg-[#F5E7D3] text-[#A66A12]"}`}>
            <i className="h-1.5 w-1.5 rounded-full bg-current" />
            {syncState === "ok" ? "已连接线上数据表" : syncState === "error" ? "同步异常" : "同步中…"}
          </span>
          <button type="button" disabled={busy} onClick={() => void mutate(load, "已从线上数据表刷新")}
            className="rounded-xl border border-[#E1EAF6] px-3 py-1.5 text-[#2C3E50] hover:bg-[#F7FAFE] disabled:opacity-60">
            立即同步
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className={`flex items-center justify-between rounded-xl px-4 py-2.5 text-sm ${notice.error ? "bg-[#FBECEA] text-[#C4463E]" : "bg-[#EAF1FB] text-[#2B527F]"}`}>
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs opacity-70 hover:opacity-100">关闭</button>
        </div>
      )}

      {!loading && className && scoped.records.length === 0 && (
        <div className="rounded-xl bg-[#F7FAFE] px-4 py-3 text-sm text-[#5B7496]">
          「{className}」暂未导入学情数据：可在「数据导入」中录入或批量导入该班成绩 / 作业，数据会自动归入当前班级。
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div
          role="tablist"
          aria-label="学情分析视图"
          className="inline-flex flex-wrap gap-1 rounded-xl bg-[#EDF3FA] p-1"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              title={t.desc}
              className={`rounded-lg px-3.5 py-1.5 text-sm transition-colors ${
                tab === t.id
                  ? "bg-white font-semibold text-[#2B527F] shadow-[var(--shadow-card)]"
                  : "text-[#5B7496] hover:text-[#2B527F]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {(curPeriod || prevPeriod) && tab !== "import" && tab !== "settings" && tab !== "overview" && (
          <div className="ml-auto flex items-center gap-2 text-xs text-[#5B7496]">
            <span>对比期次</span>
            <Select value={prevPeriod} onChange={setPrevPeriod} options={periods.map((p) => ({ value: p, label: p }))} />
            <span>→ 当前期次</span>
            <Select value={curPeriod} onChange={setCurPeriod} options={periods.map((p) => ({ value: p, label: p }))} />
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="正在加载学情数据">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="panel space-y-2 p-4">
              <div className="h-3 w-20 animate-pulse rounded bg-[#EDF3FA]" />
              <div className="h-7 w-16 animate-pulse rounded bg-[#EDF3FA]" />
              <div className="h-3 w-28 animate-pulse rounded bg-[#F2F7FD]" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {tab === "overview" && <OverviewTab {...shared} onJump={setTab} />}
          {tab === "import" && <DataImportTab key={`${curPeriod}|${setting.class_name}`} {...shared} />}
          {tab === "mastery" && <MasteryTab {...shared} />}
          {tab === "profile" && <ProfileTab {...shared} />}
          {tab === "tier" && <TierRemedyTab {...shared} />}
          {tab === "report" && <CompareReportTab {...shared} />}
          {tab === "settings" && <SettingsTab key={`${setting.updated_label}|${setting.teacher_name}`} {...shared} />}
        </>
      )}
    </div>
  );
}
