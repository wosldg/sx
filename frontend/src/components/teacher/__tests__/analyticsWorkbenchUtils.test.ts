import { describe, expect, it } from "vitest";

import {
  scopeDataForClass,
  settingForClass,
} from "../analyticsWorkbenchUtils";
import type { WorkbenchBootstrap, WorkbenchSetting } from "@/lib/api/analyticsWorkbench";

const baseSetting: WorkbenchSetting = {
  id: "s0",
  config_name: "个人设置",
  teacher_name: "张老师",
  class_name: "高一2班",
  current_period: "2026秋·单元检测卷",
  compare_period: "",
  weak_line: 70,
  watch_line: 75,
  extend_line: 85,
  basic_line: 70,
  attendance_warn_line: 95,
  note: "",
  demo_state: "真实数据",
  updated_label: "2026-12-30 10:00:00",
};

function makeData(): WorkbenchBootstrap {
  return {
    records: [
      { id: "r1", period: "P1", data_type: "成绩", student_name: "王梓涵", class_name: "高一2班", point_code: "", knowledge_name: "抽样", theme: "", score_rate: 80, attendance_rate: null, note: "", source: "作业批改", recorded_at: "2026-12-30" },
      { id: "r2", period: "P1", data_type: "成绩", student_name: "李思远", class_name: "高一1班", point_code: "", knowledge_name: "抽样", theme: "", score_rate: 60, attendance_rate: null, note: "", source: "作业批改", recorded_at: "2026-12-30" },
    ],
    knowledge: [
      { id: "k1", period: "P1", class_name: "高一2班", point_code: "A", knowledge_name: "抽样", theme: "", mastery: 80, prev_mastery: null, delta: null, weak_level: "良好", remedy_advice: "", remedy_status: "待补讲", source: "生成", updated_label: "" },
      { id: "k2", period: "P1", class_name: "高一1班", point_code: "A", knowledge_name: "抽样", theme: "", mastery: 60, prev_mastery: null, delta: null, weak_level: "薄弱", remedy_advice: "", remedy_status: "待补讲", source: "生成", updated_label: "" },
    ],
    reports: [
      { id: "p1", title: "2班报告", period: "P1", compare_period: "", class_name: "高一2班", class_avg: 80, prev_avg: null, improvement: null, weak_count: 0, improved_count: 0, tier_summary: "", body: "", author: "张老师", generated_at: "", source: "生成" },
      { id: "p2", title: "1班报告", period: "P1", compare_period: "", class_name: "高一1班", class_avg: 60, prev_avg: null, improvement: null, weak_count: 1, improved_count: 0, tier_summary: "", body: "", author: "张老师", generated_at: "", source: "生成" },
    ],
    settings: [baseSetting],
  };
}

describe("scopeDataForClass", () => {
  it("只保留所选班级的数据", () => {
    const scoped = scopeDataForClass(makeData(), "高一2班");
    expect(scoped.records.map((r) => r.id)).toEqual(["r1"]);
    expect(scoped.knowledge.map((k) => k.id)).toEqual(["k1"]);
    expect(scoped.reports.map((p) => p.id)).toEqual(["p1"]);
    expect(scoped.settings.map((s) => s.id)).toEqual(["s0"]);
  });

  it("没有对应班级数据时返回空集合而不是其他班数据", () => {
    const scoped = scopeDataForClass(makeData(), "高一3班");
    expect(scoped.records).toHaveLength(0);
    expect(scoped.reports).toHaveLength(0);
    expect(scoped.settings).toHaveLength(0);
  });

  it("未指定班级时返回原始数据", () => {
    const data = makeData();
    expect(scopeDataForClass(data, "")).toBe(data);
  });
});

describe("settingForClass", () => {
  it("有该班设置时使用该班设置", () => {
    const s = settingForClass(makeData(), "高一2班");
    expect(s.class_name).toBe("高一2班");
    expect(s.weak_line).toBe(70);
  });

  it("新班级没有设置时沿用教师默认阈值并覆盖班级名", () => {
    const s = settingForClass(makeData(), "高一3班");
    expect(s.class_name).toBe("高一3班");
    expect(s.weak_line).toBe(70);
    expect(s.teacher_name).toBe("张老师");
  });

  it("未指定班级时回落到默认设置", () => {
    const s = settingForClass(makeData(), "");
    expect(s.class_name).toBe("高一2班");
  });
});
