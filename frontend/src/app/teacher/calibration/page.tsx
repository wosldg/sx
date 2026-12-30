import { redirect } from "next/navigation";

// 教师绩效校准已迁移到管理端，教师端旧路径保留重定向兼容
export default function TeacherCalibrationRedirectPage() {
  redirect("/admin/calibration");
}
