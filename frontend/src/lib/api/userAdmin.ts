import { apiFetch, apiFetchResponse } from "./client";

export type UserRole = "admin" | "teacher" | "student";

export interface AdminUserItem {
  id: string;
  email: string;
  username: string;
  role: string;
  disabled: boolean;
  last_login_at: string | null;
  last_active_at: string | null;
  created_at: string;
  class_ids: string[];
  class_names: string[];
  initial_password?: string | null;
}

export interface AdminUserListResponse {
  total: number;
  page: number;
  page_size: number;
  items: AdminUserItem[];
}

export interface UserStats {
  total_students: number;
  active_students: number;
  disabled_students: number;
  class_count: number;
}

export interface ClassOption {
  id: string;
  name: string;
}

export interface ImportedStudent {
  email: string;
  username: string;
  temporary_password: string;
  class_names: string[];
}

export interface ImportRowError {
  row: number;
  email: string;
  reason: string;
}

export interface UserImportResult {
  created: number;
  failed: number;
  items: ImportedStudent[];
  errors: ImportRowError[];
}

export interface BatchStatusResult {
  affected: number;
  skipped: number;
}

export interface UserOperationLogItem {
  id: string;
  operator_id: string | null;
  operator_username: string | null;
  target_user_id: string;
  action: string;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface UserOperationLogListResponse {
  total: number;
  items: UserOperationLogItem[];
}

export function listUsers(params: {
  keyword?: string;
  role?: string;
  disabled?: boolean;
  class_id?: string;
  page?: number;
  page_size?: number;
}): Promise<AdminUserListResponse> {
  const query = new URLSearchParams();
  if (params.keyword) query.set("keyword", params.keyword);
  if (params.role) query.set("role", params.role);
  if (params.disabled !== undefined) query.set("disabled", String(params.disabled));
  if (params.class_id) query.set("class_id", params.class_id);
  query.set("page", String(params.page ?? 1));
  query.set("page_size", String(params.page_size ?? 20));
  return apiFetch(`/teacher/users?${query.toString()}`);
}

export function getUserStats(): Promise<UserStats> {
  return apiFetch("/teacher/users/stats");
}

export function listStudentClasses(): Promise<ClassOption[]> {
  return apiFetch("/teacher/users/classes");
}

/** 下载学生批量导入 CSV 模板（UTF-8 BOM）。 */
export async function downloadImportTemplate(): Promise<void> {
  const response = await apiFetchResponse("/teacher/users/import/template");
  if (!response.ok) throw new Error("下载 CSV 模板失败");
  const blob = await response.blob();
  triggerCsvDownload(blob, "学生批量导入模板.csv");
}

/** 上传 CSV 批量创建学生并分配班级。 */
export function importStudentsCsv(file: File): Promise<UserImportResult> {
  const form = new FormData();
  form.append("file", file);
  return apiFetch("/teacher/users/import", {
    method: "POST",
    body: form,
  });
}

export function batchSetUserStatus(
  userIds: string[],
  disabled: boolean,
): Promise<BatchStatusResult> {
  return apiFetch("/teacher/users/batch-status", {
    method: "POST",
    body: JSON.stringify({ user_ids: userIds, disabled }),
  });
}

export function getUser(userId: string): Promise<AdminUserItem> {
  return apiFetch(`/teacher/users/${userId}`);
}

export function createUser(payload: {
  email: string;
  username: string;
  password?: string;
  role: UserRole;
  class_ids?: string[];
}): Promise<AdminUserItem> {
  return apiFetch("/teacher/users", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateUser(
  userId: string,
  payload: { username?: string; role?: UserRole; class_ids?: string[] },
): Promise<AdminUserItem> {
  return apiFetch(`/teacher/users/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function disableUser(userId: string): Promise<AdminUserItem> {
  return apiFetch(`/teacher/users/${userId}/disable`, { method: "POST" });
}

export function enableUser(userId: string): Promise<AdminUserItem> {
  return apiFetch(`/teacher/users/${userId}/enable`, { method: "POST" });
}

/** 重置密码；不传 newPassword 时由服务端生成临时密码并返回。 */
export function resetUserPassword(
  userId: string,
  newPassword?: string,
): Promise<{ message: string; temporary_password: string }> {
  return apiFetch(`/teacher/users/${userId}/reset-password`, {
    method: "POST",
    body: JSON.stringify(newPassword ? { new_password: newPassword } : {}),
  });
}

export function listOperationLogs(params?: {
  target_user_id?: string;
  limit?: number;
}): Promise<UserOperationLogListResponse> {
  const query = new URLSearchParams();
  if (params?.target_user_id) query.set("target_user_id", params.target_user_id);
  query.set("limit", String(params?.limit ?? 50));
  return apiFetch(`/teacher/users/operation-logs?${query.toString()}`);
}

function triggerCsvDownload(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

/** 导出操作日志为 CSV 下载（服务端全量导出，UTF-8 BOM，字段转义，防公式注入）。 */
export async function exportOperationLogsCsv(targetUserId?: string): Promise<void> {
  const query = targetUserId ? `?target_user_id=${targetUserId}` : "";
  const response = await apiFetchResponse(`/teacher/users/operation-logs/export${query}`);
  if (!response.ok) throw new Error("导出操作日志失败");
  const blob = await response.blob();
  triggerCsvDownload(blob, "用户管理操作日志.csv");
}
