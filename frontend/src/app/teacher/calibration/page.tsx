"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ClipboardCopy,
  Download,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import { clsx } from "clsx";

import * as calibrationApi from "@/lib/api/teacherCalibration";
import type { CalibrationBootstrap, CalibrationRow } from "@/lib/api/teacherCalibration";

type TabKey = "import" | "dist" | "anomaly" | "meeting" | "log" | "review";
type Grade = "S" | "A" | "B" | "C";

const GRADES: Grade[] = ["S", "A", "B", "C"];
const TABS: Array<{ key: TabKey; label: string; hint: string }> = [
  { key: "import", label: "分数导入", hint: "按教研组录入与维护初评数据" },
  { key: "dist", label: "分布诊断", hint: "对照公司指导比例" },
  { key: "anomaly", label: "异常识别", hint: "过松 / 过紧 / 扎堆" },
  { key: "meeting", label: "校准会材料", hint: "重点讨论清单" },
  { key: "log", label: "调整记录", hint: "逐人调档与理由留痕" },
  { key: "review", label: "结果复盘", hint: "校准前后变化" },
];

const GRADE_COLOR: Record<Grade, string> = {
  S: "bg-[#EAF1FB] text-[#335FA3] border-[#CFE0F5]",
  A: "bg-[#F2F7FD] text-[#3E72BE] border-[#CFE0F5]",
  B: "bg-[#FBF3DF] text-[#A66A12] border-[#F0DFB5]",
  C: "bg-[#FBECEA] text-[#C4463E] border-[#F2D0CB]",
};

const GRADE_BAR: Record<Grade, string> = {
  S: "bg-[#335FA3] text-white",
  A: "bg-[#7FA8DC] text-[#1E3A5F]",
  B: "bg-[#EFCB78] text-[#6B4A0B]",
  C: "bg-[#E4A09A] text-[#6E231D]",
};

const GRADE_REPRESENTATIVE: Record<Grade, number> = { S: 93, A: 85, B: 75, C: 66 };

function str(v: unknown): string {
  return v == null ? "" : String(v);
}
function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function gradeOfScore(score: number): Grade {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  return "C";
}
function pct(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function nowLabel(): string {
  const d = new Date();
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface DeptAnalysis {
  dept: string;
  n: number;
  post: Record<Grade, number>;
  final: Record<Grade, number>;
  postPct: Record<Grade, number>;
  finalPct: Record<Grade, number>;
  anomalies: string[];
  avgDelta: number;
}

type DialogState =
  | null
  | { type: "settings" }
  | { type: "editScore"; row: CalibrationRow }
  | { type: "adjust"; row: CalibrationRow; direction: 1 | -1 }
  | { type: "editAdjustReason"; row: CalibrationRow }
  | { type: "meetingConclusion"; row: CalibrationRow }
  | { type: "addMeeting" }
  | { type: "confirmClear" };

export default function TeacherCalibrationPage() {
  const [data, setData] = useState<CalibrationBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [tab, setTab] = useState<TabKey>("import");
  const [selectedDept, setSelectedDept] = useState("全部教研组");
  const [dialog, setDialog] = useState<DialogState>(null);
  const [importText, setImportText] = useState("");
  const [importDept, setImportDept] = useState("初一数学组");
  const [newRow, setNewRow] = useState({ name: "", position: "一级教师", score: "", comment: "" });

  // 弹窗表单局部状态
  const [form, setForm] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await calibrationApi.bootstrapCalibration();
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载绩效校准数据失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const settings = data?.settings ?? {};
  const scores = data?.scores ?? [];
  const adjustments = data?.adjustments ?? [];
  const meeting = data?.meeting ?? [];
  const period = str(settings["评定期次"]) || "2026秋季学期·期末绩效校准";
  const signature = str(settings["署名"]) || "数学教研组长";
  const target: Record<Grade, number> = {
    S: num(settings["指导比例S"], 10),
    A: num(settings["指导比例A"], 30),
    B: num(settings["指导比例B"], 50),
    C: num(settings["指导比例C"], 10),
  };
  const anomalyThreshold = num(settings["异常阈值"], 8);
  const clusterThreshold = num(settings["扎堆阈值"], 60);
  const isDemo = scores.some((r) => str(r["数据来源"]) === "演示");

  const depts = useMemo(() => {
    const set = new Set<string>();
    scores.forEach((r) => set.add(str(r["部门"])));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-CN"));
  }, [scores]);

  const analyses: DeptAnalysis[] = useMemo(() => {
    const groups = new Map<string, CalibrationRow[]>();
    scores.forEach((r) => {
      const d = str(r["部门"]) || "未分组";
      groups.set(d, [...(groups.get(d) ?? []), r]);
    });
    const result: DeptAnalysis[] = [];
    const allRows = [...scores];
    const keys = ["全部", ...Array.from(groups.keys())];
    keys.forEach((dept) => {
      const rows = dept === "全部" ? allRows : (groups.get(dept) ?? []);
      const post: Record<Grade, number> = { S: 0, A: 0, B: 0, C: 0 };
      const final: Record<Grade, number> = { S: 0, A: 0, B: 0, C: 0 };
      rows.forEach((r) => {
        const pg = (str(r["初评等级"]) || gradeOfScore(num(r["初评分数"]))) as Grade;
        const fg = (str(r["校准后等级"]) || pg) as Grade;
        if (pg in post) post[pg] += 1;
        if (fg in final) final[fg] += 1;
      });
      const n = rows.length;
      const postPct = {} as Record<Grade, number>;
      const finalPct = {} as Record<Grade, number>;
      GRADES.forEach((g) => {
        postPct[g] = round1(pct(post[g], n));
        finalPct[g] = round1(pct(final[g], n));
      });
      const anomalies: string[] = [];
      if (postPct.S - target.S > anomalyThreshold) anomalies.push("打分过松");
      if (postPct.C - target.C > anomalyThreshold || target.S - postPct.S > anomalyThreshold) {
        anomalies.push("打分过紧");
      }
      if (GRADES.some((g) => postPct[g] >= clusterThreshold)) anomalies.push("分数扎堆");
      const avgDelta = n
        ? round1(GRADES.reduce((acc, g) => acc + Math.abs(finalPct[g] - target[g]), 0) / 4)
        : 0;
      result.push({ dept, n, post, final, postPct, finalPct, anomalies, avgDelta });
    });
    return result;
  }, [scores, target, anomalyThreshold, clusterThreshold]);

  const anomalyDepts = analyses.filter((a) => a.dept !== "全部" && a.anomalies.length > 0);
  const currentAnalysis = analyses.find((a) => a.dept === (selectedDept === "全部教研组" ? "全部" : selectedDept)) ?? analyses[0];

  const boundaryCases = useMemo(() => {
    const rows = scores.filter((r) => selectedDept === "全部教研组" || str(r["部门"]) === selectedDept);
    const clusterDepts = new Set(
      analyses.filter((a) => a.dept !== "全部" && a.anomalies.includes("分数扎堆")).map((a) => a.dept),
    );
    return rows
      .map((r) => {
        const pg = (str(r["初评等级"]) || gradeOfScore(num(r["初评分数"]))) as Grade;
        const s = num(r["初评分数"]);
        const fg = (str(r["校准后等级"]) || pg) as Grade;
        const reasons: string[] = [];
        if (pg === "S" && s <= 92) reasons.push("S 档边界，需核验公开课与命题质量证据");
        if (clusterDepts.has(str(r["部门"])) && (pg === "B" || pg === "A") && s >= 78) {
          reasons.push("处于扎堆等级上沿，建议结合学情改进证据二次复核");
        }
        if (fg !== pg) reasons.push(`已发生 ${pg}→${fg} 调档，需确认依据一致`);
        return { row: r, reasons };
      })
      .filter((x) => x.reasons.length > 0);
  }, [scores, selectedDept, analyses]);

  async function run(message: string, fn: () => Promise<unknown>, okMessage?: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
      setToast(okMessage ?? message);
    } catch (e) {
      setError(e instanceof Error ? e.message : message + "失败");
    } finally {
      setBusy(false);
    }
  }

  function openDialog(next: DialogState) {
    setDialog(next);
    setForm({});
    if (next?.type === "settings") {
      setForm({
        评定期次: period,
        校准会日期: str(settings["校准会日期"]),
        署名: signature,
        指导比例S: String(target.S),
        指导比例A: String(target.A),
        指导比例B: String(target.B),
        指导比例C: String(target.C),
        异常阈值: String(anomalyThreshold),
        扎堆阈值: String(clusterThreshold),
        个人备注: str(settings["个人备注"]),
      });
    } else if (next?.type === "editScore") {
      setForm({
        姓名: str(next.row["姓名"]),
        部门: str(next.row["部门"]),
        岗位: str(next.row["岗位"]),
        初评分数: String(num(next.row["初评分数"])),
        校准后分数: String(num(next.row["校准后分数"])),
        初评评语: str(next.row["初评评语"]),
      });
    } else if (next?.type === "adjust") {
      const grades: Grade[] = ["S", "A", "B", "C"];
      const idx = grades.indexOf(next.row["校准后等级"] as Grade);
      const nextGrade = grades[Math.max(0, Math.min(3, idx + next.direction))];
      setForm({
        调整后等级: nextGrade,
        调整后分数: String(GRADE_REPRESENTATIVE[nextGrade]),
        调整理由: "",
      });
    } else if (next?.type === "editAdjustReason") {
      setForm({ 调整理由: str(next.row["调整理由"]) });
    } else if (next?.type === "meetingConclusion") {
      setForm({ 会议结论: str(next.row["会议结论"]) });
    } else if (next?.type === "addMeeting") {
      setForm({
        议题对象: "",
        部门: selectedDept === "全部教研组" ? (depts[0] ?? "") : selectedDept,
        议题类型: "边界个案",
        数据依据: "",
        建议动作: "",
      });
    }
  }

  function parseImport(): Array<Record<string, string | number>> {
    const lines = importText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const rows: Array<Record<string, string | number>> = [];
    lines.forEach((line) => {
      const cells = line.split(/[,，\t]/).map((c) => c.trim()).filter(Boolean);
      if (cells.length < 2) return;
      const name = cells[0];
      const score = Number(cells[1]);
      if (!name || !Number.isFinite(score)) return;
      const grade = (GRADES.includes(cells[2] as Grade) ? cells[2] : gradeOfScore(score)) as Grade;
      const finalScore = cells[3] && Number.isFinite(Number(cells[3])) ? Number(cells[3]) : score;
      rows.push({
        姓名: name,
        部门: cells[4] || importDept,
        岗位: cells[5] || "一级教师",
        初评分数: score,
        初评等级: grade,
        校准后分数: finalScore,
        校准后等级: gradeOfScore(finalScore),
        初评评语: cells.slice(6).join("；"),
        数据来源: "真实数据",
        评定期次: period,
      });
    });
    return rows;
  }

  function exportCsv() {
    const head = ["姓名", "部门", "岗位", "初评分数", "初评等级", "校准后分数", "校准后等级", "初评评语", "评定期次"];
    const lines = [head.join(",")].concat(
      scores.map((r) => head.map((k) => `"${str(r[k]).replace(/"/g, '""')}"`).join(",")),
    );
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `教师绩效校准_${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setToast("已导出 CSV");
  }

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => setToast(`${label}已复制`),
      () => setError("复制失败，请手动选择文本"),
    );
  }

  function meetingMaterialText() {
    let t = `教师绩效校准会材料 · ${period}\n日期：${str(settings["校准会日期"]) || "待定"}　主持：${signature}\n\n`;
    meeting.forEach((m, i) => {
      t += `${i + 1}. [${str(m["讨论状态"])}] ${str(m["议题对象"])}（${str(m["部门"])} / ${str(m["议题类型"])}）\n`;
      t += `   依据：${str(m["数据依据"])}\n   建议：${str(m["建议动作"])}\n`;
      if (str(m["会议结论"])) t += `   结论：${str(m["会议结论"])}\n`;
    });
    return t;
  }

  function minutesText() {
    let t = `教师绩效校准会纪要 · ${period}\n\n调整记录：\n`;
    adjustments.forEach((a) => {
      t += `· ${str(a["教师姓名"])}（${str(a["部门"])}）${str(a["调整前等级"])}→${str(a["调整后等级"])}：${str(a["调整理由"])}\n`;
    });
    t += "\n最终分布：\n";
    analyses.filter((a) => a.dept !== "全部").forEach((a) => {
      t += `${a.dept}（${a.n}人）：${GRADES.map((g) => `${g} ${a.finalPct[g]}%`).join(" / ")}\n`;
    });
    return t;
  }

  async function generateMeetingItems() {
    const existingSubjects = new Set(meeting.map((m) => str(m["议题对象"])));
    const items: Array<Record<string, string | number>> = [];
    anomalyDepts.forEach((a) => {
      const types = a.anomalies;
      const evidence = `初评 S ${a.postPct.S}%（目标 ${target.S}%）、A ${a.postPct.A}%、B ${a.postPct.B}%、C ${a.postPct.C}%；最大偏离 ${a.avgDelta} 个百分点`;
      const subject = `${a.dept}（整体分布·${types.join("/")}）`;
      if (!existingSubjects.has(subject)) {
        items.push({
          议题对象: subject,
          部门: a.dept,
          议题类型: types[0] === "分数扎堆" ? "分数扎堆" : types[0],
          数据依据: evidence,
          建议动作: types.includes("打分过松")
            ? "复核公开课、命题质量与学情改进证据，挤掉评价水分"
            : types.includes("打分过紧")
              ? "复核教学工作量与竞赛辅导贡献，避免系统性压档"
              : "在扎堆区间内按证据二次排序，拉开区分度",
          讨论状态: "待讨论",
          数据来源: "真实数据",
        });
      }
    });
    boundaryCases.slice(0, 8).forEach((c) => {
      const subject = `${str(c.row["姓名"])}（${str(c.row["部门"])}·边界个案）`;
      if (!existingSubjects.has(subject)) {
        items.push({
          议题对象: subject,
          部门: str(c.row["部门"]),
          议题类型: "边界个案",
          数据依据: `初评 ${str(c.row["初评等级"])} / ${num(c.row["初评分数"])} 分；${c.reasons.join("；")}`,
          建议动作: "逐项核验教学实绩与教研贡献后定档",
          讨论状态: "待讨论",
          关联教师: str(c.row["姓名"]),
          数据来源: "真实数据",
        });
      }
    });
    if (!items.length) {
      setToast("当前没有需要新增的讨论议题");
      return;
    }
    await run("生成讨论清单", async () => {
      for (const item of items) {
        await calibrationApi.createCalibrationMeeting(item);
      }
    }, `已新增 ${items.length} 条讨论议题`);
  }

  async function submitDialog() {
    if (!dialog) return;
    if (dialog.type === "settings") {
      const payload: Record<string, string | number> = { ...form, 更新时间: nowLabel() };
      GRADES.forEach((g) => { payload[`指导比例${g}`] = num(form[`指导比例${g}`]); });
      payload["异常阈值"] = num(form["异常阈值"]);
      payload["扎堆阈值"] = num(form["扎堆阈值"]);
      await run("保存设置", () => calibrationApi.saveCalibrationSettings(payload), "个人设置已保存到后端");
    } else if (dialog.type === "editScore") {
      const rawScore = num(form["初评分数"]);
      const finalScore = num(form["校准后分数"], rawScore);
      await run("保存分数", () => calibrationApi.patchCalibrationScore(dialog.row.id, {
        姓名: form["姓名"],
        部门: form["部门"],
        岗位: form["岗位"],
        初评分数: rawScore,
        初评等级: gradeOfScore(rawScore),
        校准后分数: finalScore,
        校准后等级: gradeOfScore(finalScore),
        初评评语: form["初评评语"],
        数据来源: "真实数据",
      }), "已保存并写回后端");
    } else if (dialog.type === "adjust") {
      const reason = (form["调整理由"] ?? "").trim();
      if (!reason) { setError("请填写调整理由"); return; }
      const fromGrade = str(dialog.row["校准后等级"]) || gradeOfScore(num(dialog.row["校准后分数"]));
      const toGrade = (form["调整后等级"] || fromGrade) as Grade;
      await run("提交调档", () => calibrationApi.createCalibrationAdjustment({
        教师姓名: str(dialog.row["姓名"]),
        部门: str(dialog.row["部门"]),
        调整前等级: fromGrade,
        调整后等级: toGrade,
        调整前分数: num(dialog.row["校准后分数"]),
        调整后分数: num(form["调整后分数"]),
        调整理由: reason,
        操作人: signature,
        调整时间: nowLabel(),
      }), "调档与留痕已写入后端");
    } else if (dialog.type === "editAdjustReason") {
      await run("保存理由", () => calibrationApi.patchCalibrationAdjustment(dialog.row.id, {
        调整理由: form["调整理由"],
      }), "调整理由已更新");
    } else if (dialog.type === "meetingConclusion") {
      await run("保存结论", () => calibrationApi.patchCalibrationMeeting(dialog.row.id, {
        会议结论: form["会议结论"],
        讨论状态: form["会议结论"] ? "已确认" : str(dialog.row["讨论状态"]),
      }), "会议结论已更新");
    } else if (dialog.type === "addMeeting") {
      if (!form["议题对象"]?.trim()) { setError("请填写议题对象"); return; }
      await run("新增议题", () => calibrationApi.createCalibrationMeeting({
        ...form,
        讨论状态: "待讨论",
        数据来源: "真实数据",
      }), "已新增讨论议题");
    } else if (dialog.type === "confirmClear") {
      await run("清空演示数据", () => calibrationApi.clearCalibrationDemo(), "演示数据已清空，可导入真实数据");
    }
    setDialog(null);
  }

  const filteredScores = scores.filter((r) => selectedDept === "全部教研组" || str(r["部门"]) === selectedDept);
  const filteredAdjustments = adjustments.filter((r) => selectedDept === "全部教研组" || str(r["部门"]) === selectedDept);
  const filteredMeeting = meeting.filter((r) => selectedDept === "全部教研组" || str(r["部门"]) === selectedDept);
  const changedTeachers = useMemo(() => {
    const s = new Set<string>();
    adjustments.forEach((a) => s.add(`${str(a["教师姓名"])}|${str(a["部门"])}`));
    return s;
  }, [adjustments]);

  if (loading && !data) {
    return (
      <div className="flex min-h-[420px] items-center justify-center text-sm text-[#5B7496]">
        <RefreshCw size={18} className="mr-2 animate-spin" /> 正在从后端加载绩效校准数据…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 页头 */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#E1EAF6] bg-white p-5 shadow-[0_6px_24px_rgba(43,82,127,0.05)]">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-[#2B527F]">教师绩效校准助手</h1>
            <span className={clsx(
              "rounded-full border px-2.5 py-0.5 text-xs font-medium",
              isDemo ? "border-[#F0DFB5] bg-[#FBF3DF] text-[#A66A12]" : "border-[#CFE0F5] bg-[#EAF1FB] text-[#335FA3]",
            )}>
              {isDemo ? "演示数据" : "真实数据"}
            </span>
            <span className="rounded-full border border-[#E1EAF6] bg-[#F7FAFE] px-2.5 py-0.5 text-xs text-[#5B7496]">
              {busy ? "正在写入后端…" : "已同步 · 后端数据库"}
            </span>
          </div>
          <p className="mt-1.5 text-sm text-[#6B7E96]">
            {period} · 按教研组校准初评等级，形成分布诊断、讨论清单与留痕复盘
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => openDialog({ type: "settings" })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D7E5F7] bg-white px-3.5 py-2 text-sm font-medium text-[#2B527F] transition hover:bg-[#F7FAFE]">
            <Settings2 size={15} /> 个人设置
          </button>
          <button type="button" onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D7E5F7] bg-white px-3.5 py-2 text-sm font-medium text-[#2B527F] transition hover:bg-[#F7FAFE]">
            <RefreshCw size={15} /> 刷新
          </button>
          <button type="button" onClick={() => openDialog({ type: "confirmClear" })}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#F2D0CB] bg-[#FBECEA] px-3.5 py-2 text-sm font-medium text-[#C4463E] transition hover:bg-[#FBECEA]">
            <Trash2 size={15} /> 一键清空演示数据
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-[#F2D0CB] bg-[#FBECEA] px-4 py-3 text-sm text-[#C4463E]">
          <span>{error}</span>
          <button type="button" onClick={() => setError("")}><X size={15} /></button>
        </div>
      )}
      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-[#CFE0F5] bg-[#EAF1FB] px-4 py-2.5 text-sm text-[#335FA3]">
          <Check size={15} /> {toast}
        </div>
      )}

      {/* KPI */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { k: "参评教师", v: `${scores.length} 人`, s: `${depts.length} 个教研组` },
          { k: "初评异常组", v: `${anomalyDepts.length} 个`, s: "过松 / 过紧 / 扎堆" },
          { k: "校准调整", v: `${adjustments.length} 处`, s: `${changedTeachers.size} 位教师发生调档` },
          { k: "会议议题", v: `${meeting.length} 条`, s: `待讨论 ${meeting.filter((m) => str(m["讨论状态"]) === "待讨论").length} 条` },
        ].map((card) => (
          <div key={card.k} className="rounded-2xl border border-[#E1EAF6] bg-white p-4 shadow-[0_4px_16px_rgba(43,82,127,0.04)]">
            <div className="text-xs text-[#5B7496]">{card.k}</div>
            <div className="mt-1 text-2xl font-bold text-[#2B527F]">{card.v}</div>
            <div className="mt-1 text-xs text-[#6B7E96]">{card.s}</div>
          </div>
        ))}
      </div>

      {/* 标签栏与部门筛选 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E1EAF6] bg-white px-3 py-2.5">
        <div className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button key={t.key} type="button" title={t.hint} onClick={() => setTab(t.key)}
              className={clsx(
                "rounded-xl px-3.5 py-2 text-sm font-medium transition",
                tab === t.key ? "bg-[#3E72BE] text-white shadow-[0_6px_14px_rgba(62,114,190,0.25)]" : "text-[#2C3E50] hover:bg-[#F7FAFE]",
              )}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm text-[#5B7496]">
          <span>教研组</span>
          <select value={selectedDept} onChange={(e) => setSelectedDept(e.target.value)}
            className="rounded-xl border border-[#D7E5F7] bg-white px-3 py-1.5 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]">
            <option value="全部教研组">全部教研组</option>
            {depts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded-2xl border border-[#E1EAF6] bg-white p-5 shadow-[0_6px_24px_rgba(43,82,127,0.04)]">
        {/* 1. 分数导入 */}
        {tab === "import" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#2B527F]">按教研组导入初评分数</h2>
                <p className="mt-1 text-xs text-[#5B7496]">单条录入或批量粘贴，按「姓名 + 教研组」自动去重更新，直接写入后端数据库</p>
              </div>
              <button type="button" onClick={exportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] hover:bg-[#F7FAFE]">
                <Download size={15} /> 导出 CSV
              </button>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
                <div className="mb-3 text-sm font-medium text-[#2B527F]">单条录入</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input placeholder="教师姓名" value={newRow.name} onChange={(e) => setNewRow({ ...newRow, name: e.target.value })}
                    className="rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
                  <select value={importDept} onChange={(e) => setImportDept(e.target.value)}
                    className="rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm outline-none focus:border-[#3E72BE]">
                    {(depts.length ? depts : ["初一数学组", "初二数学组", "初三数学组", "高一数学组", "高二数学组", "数学备课中心"]).map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                  <input placeholder="岗位（如一级教师）" value={newRow.position} onChange={(e) => setNewRow({ ...newRow, position: e.target.value })}
                    className="rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
                  <input type="number" placeholder="初评分数" value={newRow.score} onChange={(e) => setNewRow({ ...newRow, score: e.target.value })}
                    className="rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
                  <input placeholder="初评评语（选填）" value={newRow.comment} onChange={(e) => setNewRow({ ...newRow, comment: e.target.value })}
                    className="col-span-2 rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
                </div>
                <button type="button" disabled={busy} onClick={() => {
                  const s = Number(newRow.score);
                  if (!newRow.name.trim() || !Number.isFinite(s)) { setError("请填写姓名与初评分数"); return; }
                  const g = gradeOfScore(s);
                  void run("新增教师", () => calibrationApi.upsertCalibrationScores([{
                    姓名: newRow.name.trim(), 部门: importDept, 岗位: newRow.position.trim(),
                    初评分数: s, 初评等级: g, 校准后分数: s, 校准后等级: g,
                    初评评语: newRow.comment.trim(), 数据来源: "真实数据", 评定期次: period,
                  }]), "已写入后端数据库");
                  setNewRow({ name: "", position: "一级教师", score: "", comment: "" });
                }} className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white hover:bg-[#4E85B8] disabled:opacity-50">
                  <Plus size={15} /> 添加教师
                </button>
              </div>
              <div className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
                <div className="mb-3 text-sm font-medium text-[#2B527F]">批量粘贴</div>
                <textarea rows={5} value={importText} onChange={(e) => setImportText(e.target.value)}
                  placeholder={"姓名,分数[,等级][,校准后分数][,部门][,岗位][,评语]\n例如：\n周涛,88\n李娜,92,S,86"}
                  className="w-full rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm outline-none focus:border-[#3E72BE]" />
                <button type="button" disabled={busy} onClick={() => {
                  const rows = parseImport();
                  if (!rows.length) { setError("未解析到有效行，请按「姓名,分数」格式粘贴"); return; }
                  void run("批量导入", () => calibrationApi.upsertCalibrationScores(rows), `已导入 ${rows.length} 条记录`);
                  setImportText("");
                }} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#2B527F] px-4 py-2 text-sm font-medium text-white hover:bg-[#24476F] disabled:opacity-50">
                  <Plus size={15} /> 批量导入（{parseImport().length} 行）
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E1EAF6] text-left text-xs text-[#5B7496]">
                    <th className="py-2 pr-3 font-medium">姓名</th>
                    <th className="py-2 pr-3 font-medium">教研组</th>
                    <th className="py-2 pr-3 font-medium">岗位</th>
                    <th className="py-2 pr-3 font-medium">初评</th>
                    <th className="py-2 pr-3 font-medium">校准后</th>
                    <th className="py-2 pr-3 font-medium">评语</th>
                    <th className="py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredScores.map((r) => (
                    <tr key={r.id} className="border-b border-[#EDF3FA] hover:bg-[#F7FAFE]">
                      <td className="py-2 pr-3 font-medium text-[#2B527F]">{str(r["姓名"])}</td>
                      <td className="py-2 pr-3 text-[#5B7496]">{str(r["部门"])}</td>
                      <td className="py-2 pr-3 text-[#5B7496]">{str(r["岗位"])}</td>
                      <td className="py-2 pr-3"><span className={clsx("rounded-md border px-2 py-0.5 text-xs font-semibold", GRADE_COLOR[str(r["初评等级"]) as Grade])}>{str(r["初评等级"])} {num(r["初评分数"])}</span></td>
                      <td className="py-2 pr-3"><span className={clsx("rounded-md border px-2 py-0.5 text-xs font-semibold", GRADE_COLOR[str(r["校准后等级"]) as Grade])}>{str(r["校准后等级"])} {num(r["校准后分数"])}</span></td>
                      <td className="max-w-[220px] truncate py-2 pr-3 text-xs text-[#5B7496]">{str(r["初评评语"])}</td>
                      <td className="py-2 text-right">
                        <button type="button" onClick={() => openDialog({ type: "editScore", row: r })} className="mr-2 text-xs font-medium text-[#3E72BE] hover:underline">编辑</button>
                        <button type="button" onClick={() => void run("删除记录", () => calibrationApi.deleteCalibrationScore(r.id), "已删除该教师记录")}
                          className="text-xs font-medium text-[#C4463E] hover:underline">删除</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filteredScores.length && <p className="py-8 text-center text-sm text-[#6B7E96]">暂无数据，可导入真实数据或恢复演示数据</p>}
            </div>
          </div>
        )}

        {/* 2. 分布诊断 */}
        {tab === "dist" && currentAnalysis && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#2B527F]">等级分布诊断 · {currentAnalysis.dept}</h2>
                <p className="mt-1 text-xs text-[#5B7496]">
                  指导比例 S {target.S}% / A {target.A}% / B {target.B}% / C {target.C}%，偏离超过 {anomalyThreshold} 个百分点自动标红
                </p>
              </div>
              <span className="text-sm text-[#5B7496]">共 {currentAnalysis.n} 人</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E1EAF6] text-left text-xs text-[#5B7496]">
                    <th className="py-2 pr-3 font-medium">等级</th>
                    <th className="py-2 pr-3 font-medium">指导比例</th>
                    <th className="py-2 pr-3 font-medium">初评人数 / 占比</th>
                    <th className="py-2 pr-3 font-medium">初评偏差</th>
                    <th className="py-2 pr-3 font-medium">校准后人数 / 占比</th>
                    <th className="py-2 font-medium">校准后偏差</th>
                  </tr>
                </thead>
                <tbody>
                  {GRADES.map((g) => {
                    const d1 = round1(currentAnalysis.postPct[g] - target[g]);
                    const d2 = round1(currentAnalysis.finalPct[g] - target[g]);
                    return (
                      <tr key={g} className="border-b border-[#EDF3FA]">
                        <td className="py-2.5 pr-3"><span className={clsx("rounded-md border px-2 py-0.5 text-xs font-semibold", GRADE_COLOR[g])}>{g}</span></td>
                        <td className="py-2.5 pr-3 text-[#5B7496]">{target[g]}%</td>
                        <td className="py-2.5 pr-3 text-[#2B527F]">{currentAnalysis.post[g]} 人 / {currentAnalysis.postPct[g]}%</td>
                        <td className={clsx("py-2.5 pr-3 font-medium", Math.abs(d1) > anomalyThreshold ? "text-[#C4463E]" : "text-[#5B7496]")}>
                          {d1 > 0 ? "+" : ""}{d1} pp {Math.abs(d1) > anomalyThreshold ? "⚠" : ""}
                        </td>
                        <td className="py-2.5 pr-3 text-[#2B527F]">{currentAnalysis.final[g]} 人 / {currentAnalysis.finalPct[g]}%</td>
                        <td className={clsx("py-2.5 font-medium", Math.abs(d2) > anomalyThreshold ? "text-[#C4463E]" : "text-[#5B7496]")}>
                          {d2 > 0 ? "+" : ""}{d2} pp {Math.abs(d2) > anomalyThreshold ? "⚠" : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="space-y-2">
              <div className="text-sm font-medium text-[#2B527F]">各组初评分布条形对照</div>
              {analyses.filter((a) => a.dept !== "全部").map((a) => (
                <div key={a.dept} className="grid grid-cols-[130px_1fr] items-center gap-3 text-xs">
                  <span className="truncate text-[#2C3E50]">{a.dept} <span className="text-[#6B7E96]">({a.n})</span></span>
                  <div className="flex h-6 overflow-hidden rounded-lg border border-[#E1EAF6]">
                    {GRADES.map((g) => (
                      <div key={g} style={{ width: `${a.postPct[g]}%` }}
                        className={clsx("flex items-center justify-center font-medium", GRADE_BAR[g])}
                        title={`${g}: ${a.post[g]}人 / ${a.postPct[g]}%`}>
                        {a.postPct[g] >= 12 ? `${g} ${a.postPct[g]}%` : ""}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. 异常识别 */}
        {tab === "anomaly" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#2B527F]">异常识别</h2>
                <p className="mt-1 text-xs text-[#5B7496]">
                  打分过松：S 占比超指导比例 +{anomalyThreshold}pp；打分过紧：C 占比超指导比例 +{anomalyThreshold}pp 或 S 明显不足；分数扎堆：单档占比 ≥ {clusterThreshold}%
                </p>
              </div>
              <button type="button" disabled={busy} onClick={() => void generateMeetingItems()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#3E72BE] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#4E85B8] disabled:opacity-50">
                <Plus size={15} /> 一键写入会议清单
              </button>
            </div>
            {anomalyDepts.length ? (
              <div className="grid gap-3 md:grid-cols-2">
                {anomalyDepts.map((a) => (
                  <div key={a.dept} className="rounded-xl border border-[#F0DFB5] bg-[#fffcf6] p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#2B527F]">{a.dept}</span>
                      <span className="text-xs text-[#6B7E96]">{a.n} 人</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {a.anomalies.map((x) => (
                        <span key={x} className="inline-flex items-center gap-1 rounded-md border border-[#F2D0CB] bg-[#FBECEA] px-2 py-0.5 text-xs font-medium text-[#C4463E]">
                          <AlertTriangle size={12} /> {x}
                        </span>
                      ))}
                    </div>
                    <p className="mt-2.5 text-xs text-[#5B7496]">
                      初评 {GRADES.map((g) => `${g} ${a.postPct[g]}%`).join(" / ")}　·　指导 {GRADES.map((g) => `${g} ${target[g]}%`).join(" / ")}
                    </p>
                    <p className="mt-2 text-xs text-[#A66A12]">
                      建议：{a.anomalies.includes("打分过松") ? "复核公开课、命题质量与学情改进证据，挤掉评价水分" : a.anomalies.includes("打分过紧") ? "复核工作量与竞赛辅导贡献，避免系统性压档" : "在扎堆区间按证据二次排序，拉开区分度"}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-[#6B7E96]">当前各教研组分布均在阈值内，无异常</p>
            )}
          </div>
        )}

        {/* 4. 校准会材料 */}
        {tab === "meeting" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#2B527F]">校准会讨论清单</h2>
                <p className="mt-1 text-xs text-[#5B7496]">日期 {str(settings["校准会日期"]) || "待定"} · 主持 {signature} · 重点讨论边界个案与异常组</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void generateMeetingItems()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] hover:bg-[#F7FAFE]">
                  <Plus size={15} /> 自动生成清单
                </button>
                <button type="button" onClick={() => openDialog({ type: "addMeeting" })}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] hover:bg-[#F7FAFE]">
                  新增议题
                </button>
                <button type="button" onClick={() => copyText(meetingMaterialText(), "校准会材料")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#2B527F] px-3 py-2 text-sm text-white hover:bg-[#24476F]">
                  <ClipboardCopy size={15} /> 复制会议材料
                </button>
              </div>
            </div>
            <div className="space-y-2.5">
              {filteredMeeting.map((m, i) => (
                <div key={m.id} className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-5 w-5 items-center justify-center rounded-md bg-[#EAF1FB] text-xs font-semibold text-[#335FA3]">{i + 1}</span>
                      <div>
                        <div className="text-sm font-semibold text-[#2B527F]">{str(m["议题对象"])}</div>
                        <div className="mt-0.5 text-xs text-[#6B7E96]">{str(m["部门"])} · {str(m["议题类型"])}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select value={str(m["讨论状态"])} onChange={(e) => void run("更新状态", () => calibrationApi.patchCalibrationMeeting(m.id, { 讨论状态: e.target.value }), "讨论状态已更新")}
                        className="rounded-lg border border-[#D7E5F7] bg-white px-2 py-1 text-xs text-[#2B527F] outline-none focus:border-[#3E72BE]">
                        {["待讨论", "讨论中", "已确认", "已驳回"].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <button type="button" onClick={() => openDialog({ type: "meetingConclusion", row: m })} className="text-xs font-medium text-[#3E72BE] hover:underline">结论</button>
                      <button type="button" onClick={() => void run("删除议题", () => calibrationApi.deleteCalibrationMeeting(m.id), "已删除议题")} className="text-[#C4463E] hover:text-[#A33B34]"><Trash2 size={14} /></button>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-[#5B7496]"><span className="font-medium text-[#2C3E50]">依据：</span>{str(m["数据依据"])}</p>
                  <p className="mt-1 text-xs text-[#5B7496]"><span className="font-medium text-[#2C3E50]">建议：</span>{str(m["建议动作"])}</p>
                  {str(m["会议结论"]) && <p className="mt-1.5 rounded-lg bg-[#EAF1FB] px-2.5 py-1.5 text-xs text-[#335FA3]"><span className="font-medium">结论：</span>{str(m["会议结论"])}</p>}
                </div>
              ))}
              {!filteredMeeting.length && <p className="py-8 text-center text-sm text-[#6B7E96]">暂无讨论议题，可点击「自动生成清单」</p>}
            </div>
            {boundaryCases.length > 0 && (
              <div className="rounded-xl border border-[#E1EAF6] p-4">
                <div className="mb-2 text-sm font-medium text-[#2B527F]">待关注的边界个案（{boundaryCases.length}）</div>
                <div className="space-y-1.5">
                  {boundaryCases.slice(0, 12).map((c) => (
                    <div key={c.row.id} className="flex flex-wrap items-center gap-2 text-xs text-[#5B7496]">
                      <span className="font-medium text-[#2B527F]">{str(c.row["姓名"])}</span>
                      <span>{str(c.row["部门"])}</span>
                      <span className={clsx("rounded px-1.5 py-0.5 font-semibold", GRADE_COLOR[str(c.row["初评等级"]) as Grade])}>{str(c.row["初评等级"])} {num(c.row["初评分数"])}</span>
                      <span>— {c.reasons.join("；")}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 5. 调整记录 / 逐人调档 */}
        {tab === "log" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#2B527F]">逐人调档与调整留痕</h2>
                <p className="mt-1 text-xs text-[#5B7496]">↑ 上调等级、↓ 下调等级，必须填写理由；调档同步写回分数表并生成一条记录</p>
              </div>
              <button type="button" onClick={() => copyText(minutesText(), "校准纪要")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2B527F] px-3 py-2 text-sm text-white hover:bg-[#24476F]">
                <ClipboardCopy size={15} /> 复制校准纪要
              </button>
            </div>
            <div className="max-h-[320px] overflow-auto rounded-xl border border-[#E1EAF6]">
              <table className="w-full min-w-[620px] border-collapse text-sm">
                <thead className="sticky top-0 bg-[#F7FAFE]">
                  <tr className="border-b border-[#E1EAF6] text-left text-xs text-[#5B7496]">
                    <th className="py-2 px-3 font-medium">教师</th>
                    <th className="py-2 px-3 font-medium">教研组</th>
                    <th className="py-2 px-3 font-medium">当前等级</th>
                    <th className="py-2 px-3 text-right font-medium">校准操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredScores.map((r) => {
                    const g = (str(r["校准后等级"]) || gradeOfScore(num(r["校准后分数"]))) as Grade;
                    return (
                      <tr key={r.id} className="border-b border-[#EDF3FA] hover:bg-[#F7FAFE]">
                        <td className="py-2 px-3 font-medium text-[#2B527F]">{str(r["姓名"])}</td>
                        <td className="py-2 px-3 text-[#5B7496]">{str(r["部门"])}</td>
                        <td className="py-2 px-3"><span className={clsx("rounded-md border px-2 py-0.5 text-xs font-semibold", GRADE_COLOR[g])}>{g} {num(r["校准后分数"])}</span></td>
                        <td className="py-2 px-3 text-right">
                          <button type="button" disabled={g === "S"} onClick={() => openDialog({ type: "adjust", row: r, direction: -1 })}
                            title="上调等级" className="mr-1.5 inline-flex items-center gap-1 rounded-lg border border-[#CFE0F5] bg-[#EAF1FB] px-2.5 py-1 text-xs font-medium text-[#335FA3] hover:bg-[#CFE0F5] disabled:opacity-35">
                            <ArrowUp size={12} /> 上调
                          </button>
                          <button type="button" disabled={g === "C"} onClick={() => openDialog({ type: "adjust", row: r, direction: 1 })}
                            title="下调等级" className="inline-flex items-center gap-1 rounded-lg border border-[#F2D0CB] bg-[#FBECEA] px-2.5 py-1 text-xs font-medium text-[#C4463E] hover:bg-[#FBECEA] disabled:opacity-35">
                            <ArrowDown size={12} /> 下调
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <div className="mb-2 text-sm font-medium text-[#2B527F]">调整留痕（{filteredAdjustments.length}）</div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#E1EAF6] text-left text-xs text-[#5B7496]">
                      <th className="py-2 pr-3 font-medium">教师 / 教研组</th>
                      <th className="py-2 pr-3 font-medium">等级变化</th>
                      <th className="py-2 pr-3 font-medium">调整理由</th>
                      <th className="py-2 pr-3 font-medium">操作人 / 时间</th>
                      <th className="py-2 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAdjustments.map((a) => (
                      <tr key={a.id} className="border-b border-[#EDF3FA]">
                        <td className="py-2.5 pr-3 text-[#2B527F]"><span className="font-medium">{str(a["教师姓名"])}</span><span className="ml-1 text-xs text-[#6B7E96]">{str(a["部门"])}</span></td>
                        <td className="py-2.5 pr-3 text-xs">
                          <span className={clsx("rounded px-1.5 py-0.5 font-semibold", GRADE_COLOR[str(a["调整前等级"]) as Grade])}>{str(a["调整前等级"])} {num(a["调整前分数"])}</span>
                          <span className="mx-1 text-[#6B7E96]">→</span>
                          <span className={clsx("rounded px-1.5 py-0.5 font-semibold", GRADE_COLOR[str(a["调整后等级"]) as Grade])}>{str(a["调整后等级"])} {num(a["调整后分数"])}</span>
                        </td>
                        <td className="max-w-[280px] py-2.5 pr-3 text-xs text-[#5B7496]">{str(a["调整理由"])}</td>
                        <td className="py-2.5 pr-3 text-xs text-[#6B7E96]">{str(a["操作人"])}<br />{str(a["调整时间"])}</td>
                        <td className="py-2.5 text-right">
                          <button type="button" onClick={() => openDialog({ type: "editAdjustReason", row: a })} className="mr-2 text-xs font-medium text-[#3E72BE] hover:underline">改理由</button>
                          <button type="button" onClick={() => void run("删除留痕", () => calibrationApi.deleteCalibrationAdjustment(a.id), "已删除该条留痕")}
                            className="text-xs font-medium text-[#C4463E] hover:underline">删除</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!filteredAdjustments.length && <p className="py-6 text-center text-sm text-[#6B7E96]">暂无调整记录</p>}
              </div>
            </div>
          </div>
        )}

        {/* 6. 结果复盘 */}
        {tab === "review" && currentAnalysis && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#2B527F]">结果复盘 · {currentAnalysis.dept}</h2>
              <p className="mt-1 text-xs text-[#5B7496]">对比校准前后等级分布与指导比例的偏离，并查看等级变动矩阵</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
                <div className="text-xs text-[#5B7496]">初评平均绝对偏差</div>
                <div className="mt-1 text-2xl font-bold text-[#C4463E]">
                  {round1(GRADES.reduce((acc, g) => acc + Math.abs(currentAnalysis.postPct[g] - target[g]), 0) / 4)} pp
                </div>
              </div>
              <div className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
                <div className="text-xs text-[#5B7496]">校准后平均绝对偏差</div>
                <div className="mt-1 text-2xl font-bold text-[#335FA3]">{currentAnalysis.avgDelta} pp</div>
              </div>
              <div className="rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-4">
                <div className="text-xs text-[#5B7496]">偏差改善</div>
                <div className="mt-1 text-2xl font-bold text-[#2B527F]">
                  {round1(GRADES.reduce((acc, g) => acc + Math.abs(currentAnalysis.postPct[g] - target[g]), 0) / 4) - currentAnalysis.avgDelta > 0 ? "+" : ""}
                  {round1(GRADES.reduce((acc, g) => acc + Math.abs(currentAnalysis.postPct[g] - target[g]), 0) / 4 - currentAnalysis.avgDelta)} pp
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#E1EAF6] text-left text-xs text-[#5B7496]">
                    <th className="py-2 pr-3 font-medium">等级</th>
                    <th className="py-2 pr-3 font-medium">指导</th>
                    <th className="py-2 pr-3 font-medium">初评占比</th>
                    <th className="py-2 font-medium">校准后占比</th>
                  </tr>
                </thead>
                <tbody>
                  {GRADES.map((g) => (
                    <tr key={g} className="border-b border-[#EDF3FA]">
                      <td className="py-2 pr-3"><span className={clsx("rounded-md border px-2 py-0.5 text-xs font-semibold", GRADE_COLOR[g])}>{g}</span></td>
                      <td className="py-2 pr-3 text-[#5B7496]">{target[g]}%</td>
                      <td className="py-2 pr-3 text-[#C4463E]">{currentAnalysis.postPct[g]}%</td>
                      <td className="py-2 text-[#335FA3]">{currentAnalysis.finalPct[g]}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <div className="mb-2 text-sm font-medium text-[#2B527F]">4×4 等级变动矩阵（行：初评 → 列：校准后）</div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] border-collapse text-center text-sm">
                  <thead>
                    <tr className="text-xs text-[#5B7496]">
                      <th className="py-2">初评 \ 校准后</th>
                      {GRADES.map((g) => <th key={g} className="py-2">{g}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {GRADES.map((from) => (
                      <tr key={from} className="border-t border-[#E1EAF6]">
                        <td className="py-2 font-semibold text-[#2B527F]">{from}</td>
                        {GRADES.map((to) => {
                          const rows = scores.filter((r) =>
                            (selectedDept === "全部教研组" || str(r["部门"]) === selectedDept) &&
                            (str(r["初评等级"]) || gradeOfScore(num(r["初评分数"]))) === from &&
                            (str(r["校准后等级"]) || str(r["初评等级"])) === to,
                          );
                          return (
                            <td key={to} className={clsx("py-2", from === to ? "text-[#6B7E96]" : "font-semibold text-[#3E72BE]")}>
                              {rows.length}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="rounded-xl border border-[#CFE0F5] bg-[#EAF1FB] p-4 text-sm text-[#335FA3]">
              <span className="font-semibold">复盘结论：</span>
              {currentAnalysis.avgDelta <= anomalyThreshold
                ? "校准后分布已收敛至指导比例附近，各档偏差在阈值内，可归档本次校准结果。"
                : `校准后仍有 ${currentAnalysis.avgDelta} pp 的平均偏差，建议结合调整记录与会议结论再复核一次边界个案。`}
              {adjustments.length > 0 && ` 本次共留痕 ${adjustments.length} 处调档，涉及 ${changedTeachers.size} 位教师。`}
            </div>
          </div>
        )}
      </div>

      {/* 弹窗 */}
      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E3A5F]/40 p-4" onClick={() => setDialog(null)}>
          <div className="w-full max-w-lg rounded-2xl border border-[#E1EAF6] bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#2B527F]">
                {dialog.type === "settings" ? "个人设置"
                  : dialog.type === "editScore" ? "编辑教师分数"
                    : dialog.type === "adjust" ? (dialog.direction === -1 ? "上调等级" : "下调等级") + " · " + str(dialog.row["姓名"])
                      : dialog.type === "editAdjustReason" ? "修改调整理由"
                        : dialog.type === "meetingConclusion" ? "填写会议结论"
                          : dialog.type === "addMeeting" ? "新增讨论议题" : "确认清空演示数据"}
              </h3>
              <button type="button" onClick={() => setDialog(null)} className="text-[#5B7496] hover:text-[#2B527F]"><X size={18} /></button>
            </div>

            {dialog.type === "confirmClear" ? (
              <div className="mt-4 space-y-3 text-sm text-[#5B7496]">
                <p>将删除后端数据库中所有「演示」来源的初评分数、调整记录与会议议题，个人设置会保留。清空后不会自动回填演示数据，可直接导入你自己的真实数据。</p>
                <p className="rounded-lg bg-[#FBECEA] px-3 py-2 text-[#C4463E]">此操作不可撤销，请确认已准备好真实数据。</p>
              </div>
            ) : dialog.type === "settings" ? (
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {[
                  ["评定期次", "col-span-2"], ["校准会日期", ""], ["署名", ""],
                  ["指导比例S", ""], ["指导比例A", ""], ["指导比例B", ""], ["指导比例C", ""],
                  ["异常阈值", ""], ["扎堆阈值", ""],
                ].map(([key, span]) => (
                  <label key={key} className={clsx("block", span)}>
                    <span className="mb-1 block text-xs text-[#5B7496]">{key}</span>
                    <input value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                      className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                  </label>
                ))}
                <label className="col-span-2">
                  <span className="mb-1 block text-xs text-[#5B7496]">个人备注</span>
                  <textarea rows={2} value={form["个人备注"] ?? ""} onChange={(e) => setForm({ ...form, 个人备注: e.target.value })}
                    className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                </label>
              </div>
            ) : dialog.type === "editScore" ? (
              <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                {["姓名", "部门", "岗位", "初评分数", "校准后分数"].map((key) => (
                  <label key={key}>
                    <span className="mb-1 block text-xs text-[#5B7496]">{key}</span>
                    <input value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                      className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                  </label>
                ))}
                <label className="col-span-2">
                  <span className="mb-1 block text-xs text-[#5B7496]">初评评语</span>
                  <textarea rows={2} value={form["初评评语"] ?? ""} onChange={(e) => setForm({ ...form, 初评评语: e.target.value })}
                    className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                </label>
              </div>
            ) : dialog.type === "adjust" ? (
              <div className="mt-4 space-y-3 text-sm">
                <div className="rounded-lg bg-[#F7FAFE] px-3 py-2 text-xs text-[#5B7496]">
                  {str(dialog.row["部门"])} · 当前 {str(dialog.row["校准后等级"])} / {num(dialog.row["校准后分数"])} 分
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="mb-1 block text-xs text-[#5B7496]">调整后等级</span>
                    <select value={form["调整后等级"] ?? ""} onChange={(e) => setForm({ ...form, 调整后等级: e.target.value, 调整后分数: String(GRADE_REPRESENTATIVE[e.target.value as Grade]) })}
                      className="w-full rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]">
                      {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs text-[#5B7496]">调整后分数</span>
                    <input type="number" value={form["调整后分数"] ?? ""} onChange={(e) => setForm({ ...form, 调整后分数: e.target.value })}
                      className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#5B7496]">调整理由（必填）</span>
                  <textarea rows={3} value={form["调整理由"] ?? ""} onChange={(e) => setForm({ ...form, 调整理由: e.target.value })}
                    placeholder="例如：复核公开课与命题质量证据，暂不足以支撑 S 档"
                    className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                </label>
              </div>
            ) : dialog.type === "editAdjustReason" ? (
              <div className="mt-4">
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-[#5B7496]">调整理由</span>
                  <textarea rows={3} value={form["调整理由"] ?? ""} onChange={(e) => setForm({ ...form, 调整理由: e.target.value })}
                    className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                </label>
              </div>
            ) : dialog.type === "meetingConclusion" ? (
              <div className="mt-4">
                <div className="mb-2 text-xs text-[#5B7496]">{str(dialog.row["议题对象"])} · {str(dialog.row["数据依据"])}</div>
                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-[#5B7496]">会议结论</span>
                  <textarea rows={3} value={form["会议结论"] ?? ""} onChange={(e) => setForm({ ...form, 会议结论: e.target.value })}
                    placeholder="填写后将自动标记为「已确认」"
                    className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                </label>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {["议题对象", "部门", "议题类型", "数据依据", "建议动作"].map((key) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-xs text-[#5B7496]">{key}</span>
                    {key === "议题类型" ? (
                      <select value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                        className="w-full rounded-lg border border-[#D7E5F7] bg-white px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]">
                        {["打分过松", "打分过紧", "分数扎堆", "边界个案", "自定义"].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    ) : (
                      <input value={form[key] ?? ""} onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                        className="w-full rounded-lg border border-[#D7E5F7] px-3 py-2 text-sm text-[#2B527F] outline-none focus:border-[#3E72BE]" />
                    )}
                  </label>
                ))}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setDialog(null)}
                className="rounded-xl border border-[#D7E5F7] px-4 py-2 text-sm text-[#5B7496] hover:bg-[#F7FAFE]">取消</button>
              <button type="button" disabled={busy} onClick={() => void submitDialog()}
                className={clsx(
                  "rounded-xl px-4 py-2 text-sm font-medium text-white disabled:opacity-50",
                  dialog.type === "confirmClear" ? "bg-[#C4463E] hover:bg-[#A33B34]" : "bg-[#3E72BE] hover:bg-[#4E85B8]",
                )}>
                {dialog.type === "confirmClear" ? "确认清空" : "保存"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
