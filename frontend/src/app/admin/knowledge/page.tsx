'use client';

import { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Trash2,
  Eye,
  Upload,
  Download,
  Loader2,
} from 'lucide-react';
import { adminApi } from '@/lib/api/admin';
import { getErrorDetail } from '@/lib/error';

interface ApiResponse<T> {
  data: T;
  total: number;
  page: number;
  page_size: number;
}

interface ImportResult {
  total_skills: number;
  total_modules: number;
  total_questions: number;
  warnings: string[];
  errors: string[];
}

interface KnowledgeBase {
  id: string;
  name: string;
  job_id: string;
  job_name: string;
  version: string;
  status: string;
  skills_count: number;
  updated_at: string;
}

function StatusBadge({ status }: { status: string }) {
  const colorMap: Record<string, string> = {
    draft: 'bg-[var(--color-card-secondary)] text-[var(--color-text-secondary)]',
    published: 'bg-[#E4F5EC] text-[#2E7D5B]',
    archived: 'bg-[#FBECEA] text-[#C4463E]',
  };
  const textMap: Record<string, string> = {
    draft: '草稿',
    published: '已发布',
    archived: '已归档',
  };
  return (
    <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium ${colorMap[status] || 'bg-[var(--color-card-secondary)]'}`}>
      {textMap[status] || status}
    </span>
  );
}

export default function KnowledgeListPage() {
  const [list, setList] = useState<KnowledgeBase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newJobId, setNewJobId] = useState('');
  const [newJobName, setNewJobName] = useState('');
  const [creating, setCreating] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [globalImportOpen, setGlobalImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  async function handleExport(format: 'json' | 'excel' | 'csv') {
    if (!list.length) return;
    const firstId = list[0]?.id;
    if (!firstId) return;
    try {
      const ext = format === 'excel' ? 'xlsx' : format;
      await adminApi.download(`/admin/knowledge/${firstId}/export?format=${format}`, `knowledge_export.${ext}`);
    } catch (e) {
      setError('导出失败，请重试');
    }
  }

  async function handleGlobalImport() {
    if (!importFile) return;
    setImporting(true);
    setImportResult(null);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await adminApi.postForm<ImportResult>('/admin/knowledge/import', fd);
      setImportResult(res);
      fetchList();
      setGlobalImportOpen(false);
    } catch (e: unknown) {
      const message = getErrorDetail(e, '导入失败');
      setImportResult({
        total_skills: 0, total_modules: 0, total_questions: 0,
        warnings: [], errors: [message],
      });
      setError(message);
    } finally {
      setImporting(false);
    }
  }

  async function fetchList() {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = {
        page: String(page),
        page_size: '20',
      };
      if (statusFilter) params.status = statusFilter;
      if (search) params.keyword = search;

      const resp = await adminApi.get<ApiResponse<KnowledgeBase[]>>('/admin/knowledge', params);
      setList(resp.data);
      setTotal(resp.total);
    } catch (e) {
      const message = e instanceof Error ? e.message : '获取知识库列表失败';
      setError(message);
      console.error('获取知识库列表失败:', e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchList();
  }, [page, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      fetchList();
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  async function handleCreate() {
    if (!newName || !newJobId || !newJobName) return;
    setCreating(true);
    try {
      await adminApi.post('/admin/knowledge', {
        name: newName,
        job_id: newJobId,
        job_name: newJobName,
      });
      setCreateOpen(false);
      setNewName('');
      setNewJobId('');
      setNewJobName('');
      fetchList();
    } catch (e) {
      console.error('创建失败:', e);
    } finally {
      setCreating(false);
    }
  }

  async function handleImport() {
    if (!importFile || !selectedId) return;
    setImporting(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const importRes = await adminApi.postForm<ImportResult>(
        `/admin/knowledge/${selectedId}/import`,
        fd,
      );
      setImportResult(importRes);
    } catch (e: unknown) {
      console.error('导入失败:', e);
      setImportResult({
        total_skills: 0,
        total_modules: 0,
        total_questions: 0,
        warnings: [],
        errors: [getErrorDetail(e, '导入失败')],
      });
    } finally {
      setImporting(false);
    }
  }

  function handleEdit(id: string) {
    window.location.href = `/admin/knowledge/${id}`;
  }

  async function handleDelete(id: string) {
    if (!confirm('确定要删除此知识库吗？此操作不可恢复。')) return;
    try {
      await adminApi.delete(`/admin/knowledge/${id}`);
      fetchList();
    } catch (e) {
      console.error('删除失败:', e);
    }
  }

  function handleImportOpen(id: string) {
    setSelectedId(id);
    setImportOpen(true);
    setImportFile(null);
    setImportResult(null);
  }

  function totalPages() {
    return Math.max(1, Math.ceil(total / 20));
  }

  return (
    <div className="space-y-6">
      {/* Page header with gradient accent */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="h-7 w-1.5 rounded-full bg-gradient-to-b from-[#3E72BE] to-[#335FA3]" />
          <div>
            <h1 className="text-2xl font-bold text-[var(--color-text)]">知识库管理</h1>
            <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">
              管理岗位知识图谱数据，支持导入/导出和编辑
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setGlobalImportOpen(true);
              setImportFile(null);
              setImportResult(null);
            }}
            className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-card-secondary)] transition-colors"
          >
            <Upload size={16} />
            导入数据
          </button>
          <button
            onClick={() => handleExport('json')}
            className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-card-secondary)] transition-colors"
          >
            <Download size={16} />
            导出数据
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#3E72BE] to-[#335FA3] px-4 py-2 text-sm font-medium text-white shadow-[0_2px_8px_rgba(62, 114, 190,0.24)] transition-opacity hover:opacity-90"
          >
            <Plus size={16} />
            新建知识库
          </button>
        </div>
      </div>

      {/* 错误提示 */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-red-700">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
            </svg>
            <span>{error}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => { setError(null); fetchList(); }}
              className="px-3 py-1 text-sm bg-red-600 text-white rounded hover:bg-red-700"
            >
              重新加载
            </button>
            <button
              onClick={() => setError(null)}
              className="px-3 py-1 text-sm border border-red-300 text-red-700 rounded hover:bg-red-100"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex gap-3">
        <div className="relative flex-1">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-tertiary)]"
          />
          <input
            type="text"
            placeholder="搜索名称或岗位..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-lg border border-[var(--color-border)] bg-white focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-light)]"
          />
        </div>
        <select
          value={statusFilter || ''}
          onChange={(e) =>
            setStatusFilter(e.target.value || undefined)
          }
          className="rounded-lg border border-[var(--color-border)] bg-white px-3 py-2 text-sm focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-light)]"
        >
          <option value="">全部状态</option>
          <option value="draft">草稿</option>
          <option value="published">已发布</option>
          <option value="archived">已归档</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-[var(--color-border-light)] bg-white shadow-card overflow-hidden">
        <table className="w-full">
          <thead className="border-b border-[var(--color-border-light)] bg-[var(--color-card-accent)]">
            <tr>
              <th className="text-left px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">名称</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">岗位</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">状态</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">版本</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">技能数</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">更新时间</th>
              <th className="text-right px-4 py-3 text-sm font-medium text-[var(--color-text-secondary)]">操作</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="text-center py-8">
                  <Loader2 size={24} className="animate-spin mx-auto text-[var(--color-text-tertiary)]" />
                </td>
              </tr>
            ) : list.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center py-8 text-[var(--color-text-tertiary)]">
                  暂无数据
                </td>
              </tr>
            ) : (
              list.map((item) => (
                <tr key={item.id} className="border-b border-[var(--color-border-light)] hover:bg-[var(--color-card-secondary)]/30">
                  <td className="px-4 py-3 font-medium text-[var(--color-text)]">{item.name}</td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">{item.job_name}</td>
                  <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">v{item.version}</td>
                  <td className="px-4 py-3 font-medium text-[var(--color-text)]">{item.skills_count}</td>
                  <td className="px-4 py-3 text-sm text-[var(--color-text-tertiary)]">
                    {new Date(item.updated_at).toLocaleDateString('zh-CN')}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => handleEdit(item.id)}
                        className="rounded-lg bg-[#EAF1FB] px-2.5 py-1 text-xs font-medium text-[#4E85B8] transition-colors hover:bg-[#CCE0F5]"
                      >
                        <Eye size={14} />
                      </button>
                      <button
                        onClick={() => handleImportOpen(item.id)}
                        className="rounded-lg bg-[var(--color-primary-light)] px-2.5 py-1 text-xs font-medium text-[var(--color-primary-dark)] transition-colors hover:bg-[#D7E5F7]"
                      >
                        <Upload size={14} />
                      </button>
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="rounded-lg bg-[#FBECEA] px-2.5 py-1 text-xs font-medium text-[#C4463E] transition-colors hover:bg-[#FBCACA]"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages() > 1 && (
        <div className="flex justify-center gap-2">
          <button
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg px-3 py-1.5 border border-[var(--color-border)] bg-white text-sm font-medium disabled:opacity-40 hover:bg-[var(--color-card-secondary)] transition-colors"
          >
            上一页
          </button>
          <span className="py-1.5 px-4 text-sm text-[var(--color-text-secondary)]">
            第 {page} / {totalPages()} 页（共 {total} 条）
          </span>
          <button
            disabled={page >= totalPages()}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg px-3 py-1.5 border border-[var(--color-border)] bg-white text-sm font-medium disabled:opacity-40 hover:bg-[var(--color-card-secondary)] transition-colors"
          >
            下一页
          </button>
        </div>
      )}

      {/* Create Dialog */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-bold mb-4 text-[var(--color-text)]">新建知识库</h2>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium block mb-1.5 text-[var(--color-text)]">名称</label>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="例如：AI应用开发工程师" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1.5 text-[var(--color-text)]">岗位ID</label>
                <input value={newJobId} onChange={(e) => setNewJobId(e.target.value)} placeholder="例如：ai_engineer" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1.5 text-[var(--color-text)]">岗位名称</label>
                <input value={newJobName} onChange={(e) => setNewJobName(e.target.value)} placeholder="例如：AI应用开发工程师" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => setCreateOpen(false)} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-card-secondary)] text-sm font-medium transition-colors">取消</button>
              <button onClick={handleCreate} disabled={creating || !newName || !newJobId || !newJobName} className="px-4 py-2 bg-gradient-to-r from-[#3E72BE] to-[#335FA3] text-white rounded-lg hover:opacity-90 text-sm font-medium disabled:opacity-50 flex items-center gap-2 shadow-[0_2px_8px_rgba(62, 114, 190,0.24)]">
                {creating && <Loader2 size={16} className="animate-spin" />}
                创建
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Import Dialog */}
      {globalImportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-bold mb-2 text-[var(--color-text)]">导入知识数据</h2>
            <p className="text-sm text-[var(--color-text-secondary)] mb-4">
              选择文件后，将自动创建知识库并导入数据。支持 .json, .xlsx, .csv, .yaml 格式。
            </p>

            <div className="border-2 border-dashed border-[var(--color-border)] rounded-xl p-8 text-center">
              {importFile ? (
                <div className="space-y-2">
                  <p className="font-medium text-[var(--color-text)]">{importFile.name}</p>
                  <button onClick={() => setImportFile(null)} className="text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-text)]">取消选择</button>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-[var(--color-text-secondary)] mb-2">拖拽文件到此处，或点击选择文件</p>
                  <input type="file" accept=".json,.xlsx,.xls,.csv,.yaml,.yml" onChange={(e) => { const f = e.target.files?.[0]; if (f) setImportFile(f); }} className="max-w-xs" />
                </div>
              )}
            </div>

            {importResult && (
              <div className="space-y-2 bg-[var(--color-card-accent)] rounded-xl p-4 mt-4">
                <p className="font-medium text-sm text-[var(--color-text)]">导入结果</p>
                <p className="text-sm text-[var(--color-text-secondary)]">技能数：{importResult.total_skills}</p>
                <p className="text-sm text-[var(--color-text-secondary)]">模块数：{importResult.total_modules}</p>
                <p className="text-sm text-[var(--color-text-secondary)]">测评场景：{importResult.total_questions}</p>
                {importResult.errors.length > 0 && (
                  <div className="text-sm text-[#C4463E]">
                    <p>错误：</p>
                    <ul className="list-disc list-inside">
                      {importResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setGlobalImportOpen(false); setImportFile(null); setImportResult(null); }} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-card-secondary)] text-sm font-medium transition-colors">取消</button>
              <button onClick={handleGlobalImport} disabled={importing} className="px-4 py-2 bg-gradient-to-r from-[#3E72BE] to-[#335FA3] text-white rounded-lg hover:opacity-90 text-sm font-medium disabled:opacity-50 flex items-center gap-2 shadow-[0_2px_8px_rgba(62, 114, 190,0.24)]">
                {importing && <Loader2 size={16} className="animate-spin" />}
                {importResult ? '重新导入' : '开始导入'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Dialog (per-knowledge) */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-bold mb-2 text-[var(--color-text)]">导入知识数据</h2>
            <p className="text-sm text-[var(--color-text-secondary)] mb-4">支持 .json, .xlsx, .csv, .yaml 格式</p>

            <div className="border-2 border-dashed border-[var(--color-border)] rounded-xl p-8 text-center">
              {importFile ? (
                <div className="space-y-2">
                  <p className="font-medium text-[var(--color-text)]">{importFile.name}</p>
                  <button onClick={() => setImportFile(null)} className="text-sm text-[var(--color-text-secondary)] hover:text-[var(--color-text)]">取消选择</button>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-[var(--color-text-secondary)] mb-2">拖拽文件到此处，或点击选择文件</p>
                  <input type="file" accept=".json,.xlsx,.xls,.csv,.yaml,.yml" onChange={(e) => { const f = e.target.files?.[0]; if (f) setImportFile(f); }} className="max-w-xs" />
                </div>
              )}
            </div>

            {importResult && (
              <div className="space-y-2 bg-[var(--color-card-accent)] rounded-xl p-4 mt-4">
                <p className="font-medium text-sm text-[var(--color-text)]">导入结果</p>
                <p className="text-sm text-[var(--color-text-secondary)]">技能数：{importResult.total_skills}</p>
                <p className="text-sm text-[var(--color-text-secondary)]">模块数：{importResult.total_modules}</p>
                <p className="text-sm text-[var(--color-text-secondary)]">测评场景：{importResult.total_questions}</p>
                {importResult.errors.length > 0 && (
                  <div className="text-sm text-[#C4463E]">
                    <p>错误：</p>
                    <ul className="list-disc list-inside">
                      {importResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setImportOpen(false); setImportFile(null); setImportResult(null); }} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-card-secondary)] text-sm font-medium transition-colors">取消</button>
              <button onClick={handleImport} disabled={importing || !importFile || ((importResult?.errors?.length || 0) > 0)} className="px-4 py-2 bg-gradient-to-r from-[#3E72BE] to-[#335FA3] text-white rounded-lg hover:opacity-90 text-sm font-medium disabled:opacity-50 flex items-center gap-2 shadow-[0_2px_8px_rgba(62, 114, 190,0.24)]">
                {importing && <Loader2 size={16} className="animate-spin" />}
                {importResult ? '重新导入' : '开始导入'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
