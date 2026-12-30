export type ModuleIconKey =
  | "Target"
  | "BookOpen"
  | "FolderCheck"
  | "MessageSquareText"
  | "Award"
  | "Settings"
  | "Notebook"
  | "Users"
  | "Scale";

export interface ModuleNavItem {
  label: string;
  path: string;
  icon: ModuleIconKey;
  roles: Array<"teacher" | "student" | "admin">;
}

export const moduleNavItems: ModuleNavItem[] = [
  // 教师端
  { label: "出题组卷", path: "/teacher/exam", icon: "Target", roles: ["teacher"] },
  { label: "批改诊断", path: "/teacher/correction", icon: "FolderCheck", roles: ["teacher"] },
  { label: "教案生成", path: "/teacher/lesson-plans", icon: "MessageSquareText", roles: ["teacher"] },
  { label: "学情分析", path: "/teacher/analytics", icon: "Award", roles: ["teacher"] },
  { label: "绩效校准", path: "/teacher/calibration", icon: "Scale", roles: ["teacher"] },
  { label: "用户管理", path: "/teacher/users", icon: "Users", roles: ["teacher"] },
  // 学生端
  { label: "我的试卷", path: "/student/papers", icon: "FolderCheck", roles: ["student"] },
  { label: "错题本", path: "/student/notebook", icon: "Notebook", roles: ["student"] },
  // 教师端：智能辅导（教师视角为「AI 教研助手」，与学生端能力区分）
  { label: "AI 教研助手", path: "/knowledge", icon: "MessageSquareText", roles: ["teacher"] },
  // 学生端 / 管理端：智能辅导
  { label: "智能辅导", path: "/knowledge", icon: "MessageSquareText", roles: ["student", "admin"] },
  // 管理端
  { label: "知识库管理", path: "/admin/knowledge", icon: "Settings", roles: ["admin"] },
];

export function isModuleVisibleForUser(
  item: ModuleNavItem,
  userRole: string | undefined,
): boolean {
  const role = userRole === "admin" || userRole === "teacher" ? userRole : "student";
  return item.roles.includes(role);
}
