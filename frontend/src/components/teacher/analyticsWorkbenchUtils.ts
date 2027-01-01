import type {
  KnowledgeStat,
  RawRecord,
  WorkbenchBootstrap,
  WorkbenchSetting,
} from "@/lib/api/analyticsWorkbench";

export const DEFAULT_SETTING: Omit<WorkbenchSetting, "id"> = {
  config_name: "个人设置",
  teacher_name: "数学教师",
  class_name: "高一(1)班",
  current_period: "",
  compare_period: "",
  weak_line: 60,
  watch_line: 75,
  extend_line: 85,
  basic_line: 60,
  attendance_warn_line: 95,
  note: "",
  demo_state: "真实数据",
  updated_label: "",
};

export interface KnowledgeRow {
  knowledge_name: string;
  theme: string;
  mastery: number;
  prev: number | null;
  delta: number | null;
  level: "薄弱" | "关注" | "良好" | "优秀";
  stat?: KnowledgeStat;
}

export interface StudentProfile {
  student_name: string;
  avg: number;
  weak_points: string[];
  tier: "拓展层" | "巩固层" | "补基础层";
  advice: string;
  delta: number | null;
}

export function fmt(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return v.toFixed(digits);
}

export function nowLabel(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function getSetting(data: WorkbenchBootstrap): Omit<WorkbenchSetting, "id"> {
  return data.settings[0]
    ? { ...DEFAULT_SETTING, ...data.settings[0] }
    : DEFAULT_SETTING;
}

export function allPeriods(data: WorkbenchBootstrap, setting: Omit<WorkbenchSetting, "id">): string[] {
  const set = new Set<string>();
  data.records.forEach((r) => r.period && set.add(r.period));
  data.knowledge.forEach((r) => r.period && set.add(r.period));
  if (setting.current_period) set.add(setting.current_period);
  if (setting.compare_period) set.add(setting.compare_period);
  return Array.from(set);
}

/** 按班级筛选工作台四类数据；className 为空时返回原数据。 */
export function scopeDataForClass(data: WorkbenchBootstrap, className: string): WorkbenchBootstrap {
  const name = (className || "").trim();
  if (!name) return data;
  return {
    records: data.records.filter((r) => r.class_name === name),
    knowledge: data.knowledge.filter((r) => r.class_name === name),
    reports: data.reports.filter((r) => r.class_name === name),
    settings: data.settings.filter((r) => r.class_name === name),
  };
}

/** 当前班级的设置：优先取该班设置，没有则沿用教师默认参数并覆盖班级名称。 */
export function settingForClass(
  data: WorkbenchBootstrap,
  className: string,
): Omit<WorkbenchSetting, "id"> {
  const base = getSetting(data);
  const name = (className || "").trim();
  if (!name) return base;
  const matched = data.settings.find((s) => s.class_name === name);
  return { ...base, ...(matched ?? {}), class_name: name };
}

export function levelOf(v: number, setting: Omit<WorkbenchSetting, "id">): KnowledgeRow["level"] {
  if (v < setting.weak_line) return "薄弱";
  if (v < setting.watch_line) return "关注";
  if (v < setting.extend_line) return "良好";
  return "优秀";
}

/** 从原始成绩记录实时聚合某期次各知识点掌握度，并与上期对比。 */
export function computeKnowledge(
  data: WorkbenchBootstrap,
  period: string,
  prevPeriod: string,
  setting: Omit<WorkbenchSetting, "id">,
): KnowledgeRow[] {
  const avgBy = (p: string): Map<string, { sum: number; count: number; name: string; theme: string }> => {
    const map = new Map<string, { sum: number; count: number; name: string; theme: string }>();
    data.records.forEach((r) => {
      if (r.period !== p || r.data_type !== "成绩" || r.score_rate === null) return;
      const key = (r.knowledge_name || "").trim();
      if (!key) return;
      const cur = map.get(key) ?? { sum: 0, count: 0, name: r.knowledge_name, theme: r.theme };
      cur.sum += r.score_rate;
      cur.count += 1;
      cur.name = r.knowledge_name || cur.name;
      cur.theme = r.theme || cur.theme;
      map.set(key, cur);
    });
    return map;
  };
  const cur = avgBy(period);
  const prev = avgBy(prevPeriod);
  const statMap = new Map<string, KnowledgeStat>();
  data.knowledge.forEach((s) => {
    if (s.period === period && s.knowledge_name) statMap.set(s.knowledge_name.trim(), s);
  });
  const rows: KnowledgeRow[] = [];
  cur.forEach((v, key) => {
    const mastery = v.sum / Math.max(1, v.count);
    const p = prev.get(key);
    const prevVal = p ? p.sum / Math.max(1, p.count) : null;
    rows.push({
      knowledge_name: v.name || key,
      theme: v.theme,
      mastery,
      prev: prevVal,
      delta: prevVal === null ? null : mastery - prevVal,
      level: levelOf(mastery, setting),
      stat: statMap.get(key),
    });
  });
  return rows.sort((a, b) => a.mastery - b.mastery);
}

/** 按学生聚合综合得分率、薄弱点与分层建议。 */
export function computeProfiles(
  data: WorkbenchBootstrap,
  period: string,
  prevPeriod: string,
  setting: Omit<WorkbenchSetting, "id">,
  knowledgeRows: KnowledgeRow[],
): StudentProfile[] {
  const scoreMap = new Map<string, { sum: number; count: number; byPoint: Map<string, number> }>();
  data.records.forEach((r) => {
    if (r.period !== period || !r.student_name || r.student_name === "班级作业") return;
    if (r.data_type === "成绩" && r.score_rate !== null) {
      const cur = scoreMap.get(r.student_name) ?? { sum: 0, count: 0, byPoint: new Map<string, number>() };
      cur.sum += r.score_rate;
      cur.count += 1;
      const key = (r.knowledge_name || "").trim();
      if (key) {
        const p = cur.byPoint.get(key) ?? 0;
        cur.byPoint.set(key, Math.max(p, r.score_rate));
      }
      scoreMap.set(r.student_name, cur);
    }
  });
  const prevMap = new Map<string, { sum: number; count: number }>();
  data.records.forEach((r) => {
    if (r.period !== prevPeriod || r.data_type !== "成绩" || r.score_rate === null || !r.student_name) return;
    const cur = prevMap.get(r.student_name) ?? { sum: 0, count: 0 };
    cur.sum += r.score_rate;
    cur.count += 1;
    prevMap.set(r.student_name, cur);
  });
  const weakNames = knowledgeRows
    .filter((k) => k.mastery < setting.weak_line)
    .map((k) => k.knowledge_name);
  const out: StudentProfile[] = [];
  scoreMap.forEach((v, name) => {
    const avg = v.sum / Math.max(1, v.count);
    const p = prevMap.get(name);
    const delta = p ? avg - p.sum / Math.max(1, p.count) : null;
    const weak = Array.from(v.byPoint.entries())
      .filter(([, score]) => score < setting.weak_line)
      .sort((a, b) => a[1] - b[1])
      .map(([key]) => key);
    const tier: StudentProfile["tier"] =
      avg >= setting.extend_line ? "拓展层" : avg >= setting.basic_line ? "巩固层" : "补基础层";
    const advice =
      tier === "拓展层"
        ? "布置综合压轴与探究题，担任小组互助主讲"
        : tier === "巩固层"
          ? `针对 ${weak.slice(0, 2).join("、") || "中档题"} 做变式过关训练`
          : `概念回炉 + 课后答疑，优先补 ${weak.slice(0, 2).join("、") || weakNames.slice(0, 2).join("、") || "基础考点"}`;
    out.push({ student_name: name, avg, weak_points: weak, tier, advice, delta });
  });
  return out.sort((a, b) => a.avg - b.avg);
}

/** 两期对比：班级均分、知识点改善/退步、学生进退步。 */
export function computeComparison(
  data: WorkbenchBootstrap,
  period: string,
  prevPeriod: string,
  setting: Omit<WorkbenchSetting, "id">,
) {
  const curRows = computeKnowledge(data, period, prevPeriod, setting);
  const profiles = computeProfiles(data, period, prevPeriod, setting, curRows);
  const classAvg = profiles.length
    ? profiles.reduce((s, p) => s + p.avg, 0) / profiles.length
    : null;
  const prevProfiles = computeProfiles(data, prevPeriod, "", setting, computeKnowledge(data, prevPeriod, "", setting));
  const prevAvg = prevProfiles.length
    ? prevProfiles.reduce((s, p) => s + p.avg, 0) / prevProfiles.length
    : null;
  const improved = curRows.filter((k) => k.delta !== null && k.delta > 0).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
  const regressed = curRows.filter((k) => k.delta !== null && k.delta < 0).sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0));
  const improvedStudents = profiles.filter((p) => p.delta !== null && p.delta > 0).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
  const regressedStudents = profiles.filter((p) => p.delta !== null && p.delta < 0).sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0));
  return {
    classAvg,
    prevAvg,
    improvement: classAvg !== null && prevAvg !== null ? classAvg - prevAvg : null,
    weakCount: curRows.filter((k) => k.mastery < setting.weak_line).length,
    improved,
    regressed,
    improvedStudents,
    regressedStudents,
    profiles,
    knowledgeRows: curRows,
  };
}

/** 解析 CSV / TSV 文本，支持中文与英文表头。 */
export function parseImportRows(text: string): Array<Record<string, unknown>> {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = lines[0].includes("\t") ? "\t" : ",";
  const split = (line: string) => line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
  const head = split(lines[0]);
  const alias: Record<string, string> = {
    期次: "period", 数据类型: "data_type", 学生姓名: "student_name", 班级: "class_name",
    知识点: "knowledge_name", 主题: "theme", 得分率: "score_rate",
    备注: "note", 数据来源: "source", 录入时间: "recorded_at",
  };
  const keys = head.map((h) => alias[h] ?? h);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    const row: Record<string, unknown> = { source: "导入" };
    keys.forEach((k, i) => {
      const v = cells[i] ?? "";
      if (k === "score_rate") {
        row[k] = v === "" ? null : Number(v);
      } else if (k) {
        row[k] = v;
      }
    });
    return row;
  });
}
