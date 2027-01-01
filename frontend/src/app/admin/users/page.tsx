"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  School,
  ScrollText,
  Search,
  ShieldCheck,
  ShieldOff,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import * as userAdminApi from "@/lib/api/userAdmin";
import type {
  AdminUserItem,
  ClassOption,
  UserImportResult,
  UserOperationLogItem,
  UserStats,
} from "@/lib/api/userAdmin";

const ACTION_LABELS: Record<string, string> = {
  create: "创建账号",
  update: "修改资料",
  disable: "禁用账号",
  enable: "启用账号",
  reset_password: "重置密码",
  change_role: "修改角色",
  change_class: "修改班级",
};

const INPUT_CLASS =
  "w-full rounded-xl border border-[#E1EAF6] bg-white px-3 py-2 text-sm text-[#2C3E50] outline-none transition focus:border-[#3E72BE] focus:ring-2 focus:ring-[#EAF1FB] placeholder:text-[#6B7E96]";
const BTN_PRIMARY =
  "inline-flex items-center gap-1.5 rounded-xl bg-[#3E72BE] px-4 py-2 text-sm font-medium text-white shadow-[0_2px_8px_rgba(62,114,190,0.24)] transition hover:bg-[#335FA3] disabled:opacity-60";
const BTN_SECONDARY =
  "inline-flex items-center gap-1.5 rounded-xl border border-[#E1EAF6] bg-white px-4 py-2 text-sm font-medium text-[#335FA3] transition hover:border-[#D7E5F7] hover:bg-[#F2F7FD] disabled:opacity-60";
const BTN_DANGER =
  "inline-flex items-center gap-1.5 rounded-xl bg-[#C4463E] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#A33B34] disabled:opacity-60";
const CARD_CLASS =
  "rounded-2xl border border-[#E1EAF6] bg-white shadow-[0_1px_3px_rgba(43,82,127,0.04)]";

type StatusFilter = "all" | "active" | "disabled";

interface TempPasswordResult {
  title: string;
  username: string;
  password: string;
}

function StatusPill({ disabled }: { disabled: boolean }) {
  return disabled ? (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E1EAF6] bg-[#EDF3FA] px-2.5 py-1 text-xs font-medium text-[#6B7E96]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#8AA0BC]" />
      已禁用
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#BFE3D0] bg-[#E4F5EC] px-2.5 py-1 text-xs font-medium text-[#2E7D5B]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#2E7D5B]" />
      正常
    </span>
  );
}

function ClassPicker({
  options,
  value,
  onChange,
}: {
  options: ClassOption[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  if (options.length === 0) {
    return <p className="text-xs text-[#6B7E96]">暂无可选班级，可先创建班级后再分配</p>;
  }
  return (
    <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-[#E1EAF6] bg-[#F7FAFE] p-2.5">
      {options.map((cls) => {
        const checked = value.includes(cls.id);
        return (
          <label
            key={cls.id}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-[#2C3E50] transition hover:bg-[#F2F7FD]"
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() =>
                onChange(checked ? value.filter((id) => id !== cls.id) : [...value, cls.id])
              }
              className="h-4 w-4 rounded border-[#D7E5F7] accent-[#3E72BE]"
            />
            <span>{cls.name}</span>
          </label>
        );
      })}
    </div>
  );
}

function PasswordResultDialog({
  result,
  onClose,
}: {
  result: TempPasswordResult;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(result.password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 剪贴板不可用时由用户手动选中复制
      setCopied(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E4F5EC] text-[#2E7D5B]">
            <CheckCircle2 size={18} />
          </span>
          <div>
            <h2 className="text-base font-semibold text-[#2C3E50]">{result.title}</h2>
            <p className="text-xs text-[#6B7E96]">{result.username}</p>
          </div>
        </div>
        <p className="mb-2 text-sm text-[#5B7496]">临时密码（请妥善保存，仅展示一次）：</p>
        <div className="flex items-center gap-2 rounded-xl border border-[#D7E5F7] bg-[#FBFDFF] px-3 py-2.5">
          <code className="flex-1 select-all break-all font-mono text-base font-semibold text-[#2B527F]">
            {result.password}
          </code>
          <button
            type="button"
            title="复制临时密码"
            onClick={() => void handleCopy()}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#BFE3D0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2E7D5B] transition hover:bg-[#E4F5EC]"
          >
            {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
            {copied ? "已复制" : "复制"}
          </button>
        </div>
        <p className="mt-3 text-xs text-[#6B7E96]">该学生下次登录需使用此临时密码。</p>
        <div className="mt-5 flex justify-end">
          <button type="button" onClick={onClose} className={BTN_PRIMARY}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}

export default function TeacherUsersPage() {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(10);
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [classFilter, setClassFilter] = useState("");
  const [stats, setStats] = useState<UserStats | null>(null);
  const [classOptions, setClassOptions] = useState<ClassOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  // 新建学生
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ email: "", username: "", password: "" });
  const [createClassIds, setCreateClassIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // 编辑学生
  const [editing, setEditing] = useState<AdminUserItem | null>(null);
  const [editUsername, setEditUsername] = useState("");
  const [editClassIds, setEditClassIds] = useState<string[]>([]);

  // 二次确认
  const [disableTarget, setDisableTarget] = useState<AdminUserItem | null>(null);
  const [enableTarget, setEnableTarget] = useState<AdminUserItem | null>(null);
  const [resetConfirmTarget, setResetConfirmTarget] = useState<AdminUserItem | null>(null);
  const [batchConfirm, setBatchConfirm] = useState<boolean | null>(null);

  // 临时密码结果
  const [tempPasswordResult, setTempPasswordResult] = useState<TempPasswordResult | null>(null);

  // 批量导入
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<UserImportResult | null>(null);
  const [importCopied, setImportCopied] = useState(false);

  // 操作日志
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<UserOperationLogItem[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsLoading, setLogsLoading] = useState(false);
  const [exportingLogs, setExportingLogs] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const [statsRes, classesRes] = await Promise.all([
        userAdminApi.getUserStats(),
        userAdminApi.listStudentClasses(),
      ]);
      setStats(statsRes);
      setClassOptions(classesRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载统计与班级信息失败");
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await userAdminApi.listUsers({
        keyword: keyword.trim() || undefined,
        role: "student",
        disabled: statusFilter === "active" ? false : statusFilter === "disabled" ? true : undefined,
        class_id: classFilter || undefined,
        page,
        page_size: pageSize,
      });
      setUsers(res.items);
      setTotal(res.total);
      setSelectedIds([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载学生列表失败");
    } finally {
      setLoading(false);
    }
  }, [keyword, statusFilter, classFilter, page, pageSize]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const allCurrentSelected =
    users.length > 0 && users.every((u) => selectedIds.includes(u.id));
  const batchDisabled = useMemo(
    () => users.filter((u) => selectedIds.includes(u.id)).every((u) => u.disabled),
    [users, selectedIds],
  );

  function resetFilters() {
    setKeyword("");
    setStatusFilter("all");
    setClassFilter("");
    setPage(1);
    setSelectedIds([]);
  }

  function toggleSelectAll() {
    setSelectedIds(allCurrentSelected ? [] : users.map((u) => u.id));
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function refreshAll() {
    await Promise.all([loadUsers(), loadMeta()]);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const res = await userAdminApi.createUser({
        email: createForm.email.trim(),
        username: createForm.username.trim(),
        password: createForm.password || undefined,
        role: "student",
        class_ids: createClassIds,
      });
      setShowCreate(false);
      setCreateForm({ email: "", username: "", password: "" });
      setCreateClassIds([]);
      if (res.initial_password) {
        setTempPasswordResult({
          title: "学生创建成功",
          username: `${res.username}（${res.email}）`,
          password: res.initial_password,
        });
      } else {
        setMessage(`学生「${res.username}」创建成功`);
      }
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建学生账号失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit() {
    if (!editing) return;
    setSubmitting(true);
    setError("");
    try {
      await userAdminApi.updateUser(editing.id, {
        username: editUsername.trim(),
        class_ids: editClassIds,
      });
      setEditing(null);
      setMessage("学生资料已更新");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新学生失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDisable() {
    if (!disableTarget) return;
    setSubmitting(true);
    setError("");
    try {
      await userAdminApi.disableUser(disableTarget.id);
      setMessage(`已禁用「${disableTarget.username}」，其登录态已吊销`);
      setDisableTarget(null);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "禁用失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmEnable() {
    if (!enableTarget) return;
    setSubmitting(true);
    setError("");
    try {
      await userAdminApi.enableUser(enableTarget.id);
      setMessage(`已启用「${enableTarget.username}」`);
      setEnableTarget(null);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "启用失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmBatchStatus() {
    if (batchConfirm === null || selectedIds.length === 0) return;
    const disabled = batchConfirm;
    setSubmitting(true);
    setError("");
    try {
      const res = await userAdminApi.batchSetUserStatus(selectedIds, disabled);
      setBatchConfirm(null);
      setMessage(
        `批量${disabled ? "禁用" : "启用"}完成：已更新 ${res.affected} 名学生` +
          (res.skipped > 0 ? `，跳过 ${res.skipped} 名（状态未变化或不可操作）` : ""),
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量操作失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmResetPassword() {
    if (!resetConfirmTarget) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await userAdminApi.resetUserPassword(resetConfirmTarget.id);
      setTempPasswordResult({
        title: "密码已重置",
        username: `${resetConfirmTarget.username}（${resetConfirmTarget.email}）`,
        password: res.temporary_password,
      });
      setResetConfirmTarget(null);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "重置密码失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownloadTemplate() {
    setError("");
    try {
      await userAdminApi.downloadImportTemplate();
      setMessage("CSV 模板已下载，请填写后上传");
    } catch (err) {
      setError(err instanceof Error ? err.message : "下载模板失败");
    }
  }

  async function handleImport() {
    if (!importFile) return;
    setImporting(true);
    setError("");
    try {
      const res = await userAdminApi.importStudentsCsv(importFile);
      setImportResult(res);
      setMessage(`批量导入完成：成功 ${res.created} 人，失败 ${res.failed} 人`);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量导入失败");
    } finally {
      setImporting(false);
    }
  }

  async function copyAllImportedPasswords() {
    if (!importResult?.items.length) return;
    const text = importResult.items
      .map((item) => `${item.username}\t${item.email}\t${item.temporary_password}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setImportCopied(true);
      window.setTimeout(() => setImportCopied(false), 2000);
    } catch {
      setImportCopied(false);
    }
  }

  async function handleShowLogs() {
    setShowLogs(true);
    setLogsLoading(true);
    try {
      const res = await userAdminApi.listOperationLogs({ limit: 100 });
      setLogs(res.items);
      setLogsTotal(res.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载操作日志失败");
    } finally {
      setLogsLoading(false);
    }
  }

  async function handleExportLogs() {
    setExportingLogs(true);
    setError("");
    try {
      await userAdminApi.exportOperationLogsCsv();
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出操作日志失败");
    } finally {
      setExportingLogs(false);
    }
  }

  const statCards = [
    {
      label: "学生总数",
      value: stats?.total_students ?? 0,
      icon: <Users size={18} />,
      tone: "bg-[#E4F5EC] text-[#2E7D5B]",
    },
    {
      label: "正常",
      value: stats?.active_students ?? 0,
      icon: <UserCheck size={18} />,
      tone: "bg-[#E4F5EC] text-[#2E7D5B]",
    },
    {
      label: "已禁用",
      value: stats?.disabled_students ?? 0,
      icon: <UserX size={18} />,
      tone: "bg-[#EDF3FA] text-[#6B7E96]",
    },
    {
      label: "班级数",
      value: stats?.class_count ?? 0,
      icon: <School size={18} />,
      tone: "bg-[#EAE4F5] text-[#7B5EA7]",
    },
  ];

  return (
    <div className="space-y-5">
      {/* 页头 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#2B527F]">用户管理</h1>
          <p className="mt-1 text-sm text-[#5B7496]">
            学生账号管理 / 班级分配 / 禁用启用 / 重置密码 / 批量导入（管理端专用）
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleShowLogs()} className={BTN_SECONDARY}>
            <ScrollText size={16} /> 操作日志
          </button>
          <button
            type="button"
            onClick={() => {
              setImportFile(null);
              setImportResult(null);
              setImportCopied(false);
              setShowImport(true);
            }}
            className={BTN_SECONDARY}
          >
            <Upload size={16} /> 批量导入
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className={BTN_PRIMARY}
            title="新建学生账号"
          >
            <Plus size={16} /> 新建学生
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#F2D0CB] bg-[#FBECEA] px-4 py-3 text-sm text-[#C4463E]"
        >
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl border border-[#BFE3D0] bg-[#E4F5EC] px-4 py-3 text-sm text-[#2E7D5B]">
          {message}
        </p>
      )}

      {/* 统计卡 */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {statCards.map((card) => (
          <div key={card.label} className={`${CARD_CLASS} flex items-center gap-3.5 p-4`}>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.tone}`}>
              {card.icon}
            </span>
            <div>
              <p className="text-xs font-medium text-[#6B7E96]">{card.label}</p>
              <p className="mt-0.5 text-2xl font-bold text-[#2B527F]">{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* 筛选栏 */}
      <div className={`${CARD_CLASS} flex flex-wrap items-center gap-3 p-4`}>
        <div className="relative w-56">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7E96]" />
          <input
            className="w-full rounded-xl border border-[#E1EAF6] bg-white py-2 pl-9 pr-3 text-sm text-[#2C3E50] outline-none transition focus:border-[#3E72BE] focus:ring-2 focus:ring-[#EAF1FB] placeholder:text-[#6B7E96]"
            placeholder="搜索姓名 / 邮箱"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          aria-label="状态筛选"
          title="按账号状态筛选"
          className="w-32 rounded-xl border border-[#E1EAF6] bg-white px-3 py-2 text-sm text-[#2C3E50] outline-none transition focus:border-[#3E72BE] focus:ring-2 focus:ring-[#EAF1FB]"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as StatusFilter);
            setPage(1);
          }}
        >
          <option value="all">全部状态</option>
          <option value="active">正常</option>
          <option value="disabled">已禁用</option>
        </select>
        <select
          aria-label="班级筛选"
          title="按班级筛选"
          className="w-44 rounded-xl border border-[#E1EAF6] bg-white px-3 py-2 text-sm text-[#2C3E50] outline-none transition focus:border-[#3E72BE] focus:ring-2 focus:ring-[#EAF1FB]"
          value={classFilter}
          onChange={(e) => {
            setClassFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">全部班级</option>
          {classOptions.map((cls) => (
            <option key={cls.id} value={cls.id}>
              {cls.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={resetFilters} className={BTN_SECONDARY} title="清空筛选条件">
          <RotateCcw size={14} /> 重置
        </button>
        <div className="ml-auto flex items-center gap-2 text-xs text-[#5B7496]">
          {selectedIds.length > 0 && (
            <>
              <span className="rounded-full bg-[#E4F5EC] px-2.5 py-1 font-medium text-[#2E7D5B]">
                已选 {selectedIds.length} 人
              </span>
              <button
                type="button"
                title={batchDisabled ? "批量启用所选学生" : "批量禁用所选学生"}
                onClick={() => setBatchConfirm(!batchDisabled)}
                className={
                  batchDisabled
                    ? "inline-flex items-center gap-1 rounded-xl border border-[#BFE3D0] bg-[#E4F5EC] px-3 py-1.5 text-xs font-medium text-[#2E7D5B] transition hover:bg-[#BFE3D0]"
                    : "inline-flex items-center gap-1 rounded-xl border border-[#F2D0CB] bg-[#FBECEA] px-3 py-1.5 text-xs font-medium text-[#C4463E] transition hover:bg-[#F2D0CB]"
                }
              >
                {batchDisabled ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
                {batchDisabled ? "批量启用" : "批量禁用"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 学生表格 */}
      <div className={`${CARD_CLASS} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#EDF3FA] bg-[#F7FAFE] text-left text-xs font-medium text-[#5B7496]">
                <th className="w-10 px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label="全选本页学生"
                    title="全选 / 取消全选本页"
                    checked={allCurrentSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-[#D7E5F7] accent-[#3E72BE]"
                  />
                </th>
                <th className="px-3 py-3">学生</th>
                <th className="w-32 px-3 py-3">班级</th>
                <th className="w-36 px-3 py-3">最近登录</th>
                <th className="w-20 px-3 py-3">状态</th>
                <th className="w-52 px-3 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#6B7E96]">
                    <Loader2 size={20} className="mx-auto animate-spin" />
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#6B7E96]">
                    <Users size={20} className="mx-auto mb-2" />
                    暂无符合条件的学生
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr
                    key={user.id}
                    className="border-b border-[#EDF3FA] transition last:border-0 hover:bg-[#F7FAFE]"
                  >
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={`选择 ${user.username}`}
                        checked={selectedIds.includes(user.id)}
                        onChange={() => toggleSelect(user.id)}
                        className="h-4 w-4 rounded border-[#D7E5F7] accent-[#3E72BE]"
                      />
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium text-[#2C3E50]">{user.username}</p>
                      <p className="text-xs text-[#6B7E96]">{user.email}</p>
                    </td>
                    <td className="px-3 py-3 text-xs text-[#5B7496]">
                      {user.class_names.length > 0 ? user.class_names.join("、") : "—"}
                    </td>
                    <td className="px-3 py-3 text-xs text-[#5B7496]">
                      {user.last_login_at
                        ? new Date(user.last_login_at).toLocaleString()
                        : "从未登录"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <StatusPill disabled={user.disabled} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          title="编辑：修改学生姓名与班级归属"
                          onClick={() => {
                            setEditing(user);
                            setEditUsername(user.username);
                            setEditClassIds(user.class_ids);
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-medium text-[#335FA3] transition hover:bg-[#EAF1FB]"
                        >
                          <Pencil size={13} /> 编辑
                        </button>
                        <button
                          type="button"
                          title="重置密码：生成可复制的临时密码"
                          onClick={() => setResetConfirmTarget(user)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-medium text-[#335FA3] transition hover:bg-[#EAF1FB]"
                        >
                          <KeyRound size={13} /> 重置密码
                        </button>
                        <button
                          type="button"
                          title={user.disabled ? "启用：恢复该学生登录权限" : "禁用：立即吊销登录态"}
                          onClick={() =>
                            user.disabled ? setEnableTarget(user) : setDisableTarget(user)
                          }
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-medium transition ${
                            user.disabled
                              ? "text-[#2E7D5B] hover:bg-[#E4F5EC]"
                              : "text-[#C4463E] hover:bg-[#FBECEA]"
                          }`}
                        >
                          {user.disabled ? <ShieldCheck size={13} /> : <ShieldOff size={13} />}
                          {user.disabled ? "启用" : "禁用"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {/* 分页 */}
        <div className="flex items-center justify-between border-t border-[#EDF3FA] px-4 py-3 text-sm text-[#5B7496]">
          <span>
            共 {total} 名学生，第 {page}/{totalPages} 页
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-[#E1EAF6] bg-white px-3 py-1 text-xs transition hover:bg-[#F2F7FD] disabled:opacity-40"
            >
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-[#E1EAF6] bg-white px-3 py-1 text-xs transition hover:bg-[#F2F7FD] disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      </div>

      {/* 新建学生弹窗 */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#2C3E50]">新建学生账号</h2>
              <button
                type="button"
                title="关闭"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1 text-[#6B7E96] hover:bg-[#EDF3FA]"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <input
                required
                type="email"
                placeholder="邮箱"
                className={INPUT_CLASS}
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              />
              <input
                required
                minLength={2}
                placeholder="姓名 / 用户名"
                className={INPUT_CLASS}
                value={createForm.username}
                onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
              />
              <input
                type="password"
                minLength={8}
                placeholder="初始密码（留空则自动生成临时密码）"
                className={INPUT_CLASS}
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              />
              <div>
                <p className="mb-1.5 text-xs font-medium text-[#5B7496]">分配班级（可多选）</p>
                <ClassPicker
                  options={classOptions}
                  value={createClassIds}
                  onChange={setCreateClassIds}
                />
              </div>
              <p className="text-xs text-[#6B7E96]">角色固定为学生。</p>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className={BTN_SECONDARY}>
                  取消
                </button>
                <button type="submit" disabled={submitting} className={BTN_PRIMARY}>
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  创建
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 编辑学生弹窗 */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#2C3E50]">编辑学生</h2>
              <button
                type="button"
                title="关闭"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1 text-[#6B7E96] hover:bg-[#EDF3FA]"
              >
                <X size={16} />
              </button>
            </div>
            <p className="mb-4 text-xs text-[#6B7E96]">{editing.email}</p>
            <div className="space-y-3">
              <input
                required
                minLength={2}
                placeholder="姓名 / 用户名"
                className={INPUT_CLASS}
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
              />
              <div>
                <p className="mb-1.5 text-xs font-medium text-[#5B7496]">班级归属（可多选）</p>
                <ClassPicker
                  options={classOptions}
                  value={editClassIds}
                  onChange={setEditClassIds}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(null)} className={BTN_SECONDARY}>
                  取消
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSaveEdit()}
                  className={BTN_PRIMARY}
                >
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  保存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 禁用账号二次确认 */}
      {disableTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-base font-semibold text-[#2C3E50]">确认禁用账号</h2>
            <p className="mb-4 text-sm text-[#5B7496]">
              确定要禁用「{disableTarget.username}」（{disableTarget.email}）吗？
              <span className="mt-1 block font-medium text-[#C4463E]">
                禁用后该学生将立即无法登录，且当前登录态会被吊销。
              </span>
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDisableTarget(null)} className={BTN_SECONDARY}>
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmDisable()}
                className={BTN_DANGER}
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                确认禁用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 启用账号二次确认 */}
      {enableTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-base font-semibold text-[#2C3E50]">确认启用账号</h2>
            <p className="mb-4 text-sm text-[#5B7496]">
              确定要启用「{enableTarget.username}」（{enableTarget.email}）吗？
              <span className="mt-1 block text-[#2E7D5B]">启用后该学生可凭原密码正常登录。</span>
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEnableTarget(null)} className={BTN_SECONDARY}>
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmEnable()}
                className={BTN_PRIMARY}
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                确认启用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 批量启用 / 禁用二次确认 */}
      {batchConfirm !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-base font-semibold text-[#2C3E50]">
              确认批量{batchConfirm ? "禁用" : "启用"}
            </h2>
            <p className="mb-4 text-sm text-[#5B7496]">
              将对已选中的 <strong className="text-[#2B527F]">{selectedIds.length}</strong> 名学生执行
              「{batchConfirm ? "禁用" : "启用"}」操作。
              {batchConfirm && (
                <span className="mt-1 block font-medium text-[#C4463E]">
                  被禁用学生的登录态将立即吊销。
                </span>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBatchConfirm(null)} className={BTN_SECONDARY}>
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmBatchStatus()}
                className={batchConfirm ? BTN_DANGER : BTN_PRIMARY}
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                确认{batchConfirm ? "禁用" : "启用"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 重置密码二次确认 */}
      {resetConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-base font-semibold text-[#2C3E50]">确认重置密码</h2>
            <p className="mb-4 text-sm text-[#5B7496]">
              确定要重置「{resetConfirmTarget.username}」（{resetConfirmTarget.email}）的密码吗？
              <span className="mt-1 block font-medium text-[#C4463E]">
                重置后将生成新的临时密码，旧登录态立即失效。
              </span>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetConfirmTarget(null)}
                className={BTN_SECONDARY}
              >
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmResetPassword()}
                className={BTN_PRIMARY}
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                确认重置
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 临时密码展示 */}
      {tempPasswordResult && (
        <PasswordResultDialog
          result={tempPasswordResult}
          onClose={() => setTempPasswordResult(null)}
        />
      )}

      {/* 批量导入弹窗 */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#2C3E50]">批量导入学生</h2>
                <p className="mt-0.5 text-xs text-[#6B7E96]">
                  下载 CSV 模板填写后上传，自动创建学生账号并分配班级
                </p>
              </div>
              <button
                type="button"
                title="关闭"
                onClick={() => setShowImport(false)}
                className="rounded-lg p-1 text-[#6B7E96] hover:bg-[#EDF3FA]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto">
              <div className="rounded-xl border border-[#EDF3FA] bg-[#F7FAFE] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#2B527F]">
                    <FileSpreadsheet size={16} /> CSV 模板列说明
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDownloadTemplate()}
                    className={BTN_SECONDARY}
                  >
                    <Download size={14} /> 下载 CSV 模板
                  </button>
                </div>
                <ul className="mt-2.5 space-y-1 text-xs text-[#5B7496]">
                  <li>• 必填：邮箱（不可重复）、姓名；选填：初始密码、班级</li>
                  <li>• 初始密码留空时自动生成临时密码，导入成功后可一键复制账号密码清单</li>
                  <li>• 班级填写班级名称（可多个，用顿号「、」分隔），须为当前教师名下班级；留空则不分配班级</li>
                  <li>• 模板中的示例行请替换或删除后再上传，单次最多 500 行</li>
                </ul>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  title="选择 CSV 文件"
                  onChange={(e) => {
                    setImportFile(e.target.files?.[0] ?? null);
                    setImportResult(null);
                  }}
                  className="flex-1 rounded-xl border border-[#E1EAF6] bg-white px-3 py-2 text-sm text-[#2C3E50] file:mr-3 file:rounded-lg file:border-0 file:bg-[#E4F5EC] file:px-3 file:py-1 file:text-xs file:font-medium file:text-[#2E7D5B]"
                />
                <button
                  type="button"
                  disabled={!importFile || importing}
                  onClick={() => void handleImport()}
                  className={BTN_PRIMARY}
                >
                  {importing ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  {importing ? "导入中…" : "上传并创建"}
                </button>
              </div>

              {importResult && (
                <div className="space-y-3 rounded-xl border border-[#E1EAF6] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[#2B527F]">
                      导入结果：成功 {importResult.created} 人，失败 {importResult.failed} 人
                    </p>
                    {importResult.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void copyAllImportedPasswords()}
                        className={BTN_SECONDARY}
                      >
                        {importCopied ? <Check size={14} /> : <ClipboardCopy size={14} />}
                        {importCopied ? "已复制清单" : "复制全部账号密码"}
                      </button>
                    )}
                  </div>
                  {importResult.items.length > 0 && (
                    <div className="max-h-44 overflow-auto rounded-lg border border-[#EDF3FA]">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-[#F7FAFE] text-left text-[#5B7496]">
                            <th className="px-3 py-2 font-medium">姓名</th>
                            <th className="px-3 py-2 font-medium">邮箱</th>
                            <th className="px-3 py-2 font-medium">临时密码</th>
                            <th className="px-3 py-2 font-medium">班级</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importResult.items.map((item) => (
                            <tr key={item.email} className="border-t border-[#EDF3FA]">
                              <td className="px-3 py-2 text-[#2C3E50]">{item.username}</td>
                              <td className="px-3 py-2 text-[#5B7496]">{item.email}</td>
                              <td className="px-3 py-2 font-mono font-semibold text-[#2E7D5B]">
                                {item.temporary_password}
                              </td>
                              <td className="px-3 py-2 text-[#5B7496]">
                                {item.class_names.join("、") || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {importResult.errors.length > 0 && (
                    <div className="rounded-lg border border-[#F2D0CB] bg-[#FBECEA] p-3 text-xs text-[#C4463E]">
                      <p className="mb-1 font-medium">失败明细：</p>
                      <ul className="space-y-0.5">
                        {importResult.errors.map((err, idx) => (
                          <li key={`${err.row}-${idx}`}>
                            第 {err.row} 行{err.email ? `（${err.email}）` : ""}：{err.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setShowImport(false)} className={BTN_SECONDARY}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 操作日志弹窗 */}
      {showLogs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-2xl border border-[#E1EAF6] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#2C3E50]">操作日志</h2>
                <p className="mt-0.5 text-xs text-[#6B7E96]">
                  共 {logsTotal} 条，已展示最新 {logs.length} 条
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={exportingLogs}
                  onClick={() => void handleExportLogs()}
                  className={BTN_SECONDARY}
                >
                  {exportingLogs ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                  {exportingLogs ? "导出中…" : "导出 CSV（全量）"}
                </button>
                <button type="button" onClick={() => setShowLogs(false)} className={BTN_SECONDARY}>
                  关闭
                </button>
              </div>
            </div>
            <div className="overflow-auto">
              {logsLoading ? (
                <p className="py-8 text-center text-sm text-[#6B7E96]">加载中…</p>
              ) : logs.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#6B7E96]">暂无操作记录</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#EDF3FA] bg-[#F7FAFE] text-left text-xs text-[#5B7496]">
                      <th className="px-3 py-2 font-medium">时间</th>
                      <th className="px-3 py-2 font-medium">操作人</th>
                      <th className="px-3 py-2 font-medium">操作</th>
                      <th className="px-3 py-2 font-medium">目标学生</th>
                      <th className="px-3 py-2 font-medium">详情</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => (
                      <tr key={log.id} className="border-b border-[#EDF3FA] last:border-0">
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-[#5B7496]">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-xs">{log.operator_username ?? "—"}</td>
                        <td className="px-3 py-2 text-xs">{ACTION_LABELS[log.action] ?? log.action}</td>
                        <td className="px-3 py-2 text-xs text-[#6B7E96]">
                          {log.target_user_id.slice(0, 8)}
                        </td>
                        <td className="px-3 py-2 text-xs text-[#6B7E96]">
                          {Object.entries(log.detail ?? {})
                            .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("/") : v}`)
                            .join("，") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
