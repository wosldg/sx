import { redirect } from "next/navigation";

// 用户管理已迁移到管理端，教师端旧路径保留重定向兼容
export default function TeacherUsersRedirectPage() {
  redirect("/admin/users");
}
