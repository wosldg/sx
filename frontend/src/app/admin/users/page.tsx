import { redirect } from "next/navigation";

// 用户管理已迁移到教师端，保留旧路径重定向兼容
export default function AdminUsersRedirectPage() {
  redirect("/teacher/users");
}