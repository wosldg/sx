'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Save,
  Trash2,
  Plus,
  X,
  Loader2,
  Upload,
  FileJson,
} from 'lucide-react';
import { adminApi } from '@/lib/api/admin';
import { getErrorDetail } from '@/lib/error';

interface Module {
  id: string;
  title: string;
  min_level: number;
  target_level: number;
}

interface Question {
  id: string;
  scene: string;
  difficulty: number;
  options: string[];
}

interface Skill {
  id: string;
  name: string;
  target_level: number;
  priority: number;
  prereqs?: string[];
  modules?: Module[];
  bank?: Question[];
}

interface KnowledgeDetail {
  id: string;
  name: string;
  description: string | null;
  job_id: string;
  job_name: string;
  version: string;
  skills_data: Skill[];
  levels_data: Record<string, unknown>;
  meta_data: Record<string, unknown>;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface ImportResult {
  total_skills: number;
  total_modules: number;
  total_questions: number;
  warnings: string[];
  errors: string[];
}

function StatusBadge({ status }: { status: string }) {
  const colorMap: Record<string, string> = {
    draft: 'bg-gray-100 text-gray-700',
    published: 'bg-green-100 text-green-700',
    archived: 'bg-red-100 text-red-700',
  };
  const textMap: Record<string, string> = {
    draft: '草稿',
    published: '已发布',
    archived: '已归档',
  };
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${colorMap[status] || 'bg-gray-100'}`}>
      {textMap[status] || status}
    </span>
  );
}

function KnowledgeDetailInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const knowledgeId = searchParams.get('id') ?? '';

  const [detail, setDetail] = useState<KnowledgeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedSkill, setSelectedSkill] = useState<string | null>(null);
  const [skillFormOpen, setSkillFormOpen] = useState(false);
  const [moduleFormOpen, setModuleFormOpen] = useState(false);
  const [questionFormOpen, setQuestionFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    total_skills: number;
    total_modules: number;
    total_questions: number;
    warnings: string[];
    errors: string[];
  } | null>(null);

  const [skillName, setSkillName] = useState('');
  const [skillLevel, setSkillLevel] = useState(1);
  const [skillPriority, setSkillPriority] = useState(50);
  const [moduleId, setModuleId] = useState('');
  const [moduleTitle, setModuleTitle] = useState('');
  const [questionId, setQuestionId] = useState('');
  const [questionScene, setQuestionScene] = useState('');
  const [questionDifficulty, setQuestionDifficulty] = useState(1);

  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);
  const [editingModule, setEditingModule] = useState<Module | null>(null);
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);

  async function fetchDetail() {
    setLoading(true);
    try {
      const res = await adminApi.get<KnowledgeDetail>(`/admin/knowledge/${knowledgeId}`);
      setDetail(res);
    } catch (e) {
      console.error('获取知识库详情失败:', e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDetail();
  }, [knowledgeId]);

  // Debug: log status value
  console.log('[DEBUG] detail.status =', detail?.status);

  const activeSkill = detail?.skills_data?.find(
    (s) => s.id === selectedSkill,
  );

  function openNewSkillForm() {
    setEditingSkill(null);
    setSkillName('');
    setSkillLevel(1);
    setSkillPriority(50);
    setSkillFormOpen(true);
  }

  function openEditSkillForm(skill: Skill) {
    setEditingSkill(skill);
    setSkillName(skill.name);
    setSkillLevel(skill.target_level);
    setSkillPriority(skill.priority);
    setSkillFormOpen(true);
  }

  function openNewModuleForm() {
    setEditingModule(null);
    setModuleId('');
    setModuleTitle('');
    setModuleFormOpen(true);
  }

  function openEditModuleForm(mod: Module) {
    setEditingModule(mod);
    setModuleId(mod.id);
    setModuleTitle(mod.title);
    setModuleFormOpen(true);
  }

  function openNewQuestionForm() {
    setEditingQuestion(null);
    setQuestionId('');
    setQuestionScene('');
    setQuestionDifficulty(1);
    setQuestionFormOpen(true);
  }

  function openEditQuestionForm(q: Question) {
    setEditingQuestion(q);
    setQuestionId(q.id);
    setQuestionScene(q.scene);
    setQuestionDifficulty(q.difficulty);
    setQuestionFormOpen(true);
  }

  async function handleSkillSave() {
    if (!skillName) return;
    setSaving(true);
    try {
      if (editingSkill) {
        await adminApi.put(`/admin/knowledge/${knowledgeId}/skills/${editingSkill.id}`, {
          name: skillName,
          target_level: skillLevel,
          priority: skillPriority,
        });
      } else {
        const res = await adminApi.get<Skill[]>(`/admin/knowledge/${knowledgeId}/skills`);
        const newSkill: Skill = {
          id: `skill_${Date.now()}`,
          name: skillName,
          target_level: skillLevel,
          priority: skillPriority,
          modules: [],
          bank: [],
        };
        await adminApi.put(`/admin/knowledge/${knowledgeId}/skills`, [...res, newSkill]);
      }
      setSkillFormOpen(false);
      fetchDetail();
    } catch (e) {
      console.error('保存技能失败:', e);
    } finally {
      setSaving(false);
    }
  }

  async function handleModuleSave() {
    if (!moduleId || !moduleTitle || !selectedSkill) return;
    setSaving(true);
    try {
      if (editingModule) {
        const res = await adminApi.get<Module[]>(`/admin/knowledge/${knowledgeId}/skills/${selectedSkill}/modules`);
        const updatedModules = res.map((m: Module) =>
          m.id === editingModule.id ? { ...m, title: moduleTitle } : m,
        );
        await adminApi.put(`/admin/knowledge/${knowledgeId}/skills/${selectedSkill}/modules`, updatedModules);
      } else {
        await adminApi.post(`/admin/knowledge/${knowledgeId}/skills/${selectedSkill}/modules`, {
          id: moduleId,
          title: moduleTitle,
          min_level: 1,
          target_level: 2,
        });
      }
      setModuleFormOpen(false);
      fetchDetail();
    } catch (e) {
      console.error('保存模块失败:', e);
    } finally {
      setSaving(false);
    }
  }

  async function handleQuestionSave() {
    if (!questionId || !questionScene || !selectedSkill) return;
    setSaving(true);
    try {
      await adminApi.post(`/admin/knowledge/${knowledgeId}/skills/${selectedSkill}/bank`, {
        id: questionId,
        scene: questionScene,
        difficulty: questionDifficulty,
        options: [],
      });
      setQuestionFormOpen(false);
      fetchDetail();
    } catch (e) {
      console.error('保存场景失败:', e);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSkill(skillId: string) {
    if (!confirm('确定要删除此技能吗？')) return;
    try {
      await adminApi.delete(`/admin/knowledge/${knowledgeId}/skills/${skillId}`, { params: { cascade: 'true' } });
      setSelectedSkill(null);
      fetchDetail();
    } catch (e: unknown) {
      alert(getErrorDetail(e, '删除失败'));
    }
  }

  async function handleDeleteModule(moduleId: string) {
    try {
      await adminApi.delete(`/admin/knowledge/${knowledgeId}/skills/${selectedSkill}/modules/${moduleId}`);
      fetchDetail();
    } catch (e) {
      console.error('删除模块失败:', e);
    }
  }

  async function handleDeleteQuestion(questionId: string) {
    try {
      await adminApi.delete(`/admin/knowledge/${knowledgeId}/skills/${selectedSkill}/bank/${questionId}`);
      fetchDetail();
    } catch (e) {
      console.error('删除场景失败:', e);
    }
  }

  async function handleImport() {
    if (!importFile) return;
    setImporting(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const importRes = await adminApi.postForm<ImportResult>(`/admin/knowledge/${knowledgeId}/import`, fd);
      setImportResult(importRes);
    } catch (e: unknown) {
      setImportResult({
        total_skills: 0, total_modules: 0, total_questions: 0,
        warnings: [], errors: [getErrorDetail(e, '导入失败')],
      });
    } finally {
      setImporting(false);
    }
  }

  async function handlePublish() {
    if (!confirm('确定要发布此知识库吗？')) return;
    try {
      await adminApi.post(`/admin/knowledge/${knowledgeId}/publish`);
      fetchDetail();
    } catch (e) {
      console.error('发布失败:', e);
    }
  }

  async function handleArchive() {
    if (!confirm('确定要归档此知识库吗？')) return;
    try {
      await adminApi.post(`/admin/knowledge/${knowledgeId}/archive`);
      fetchDetail();
    } catch (e) {
      console.error('归档失败:', e);
    }
  }

  async function handleExport(format: string) {
    try {
      const ext = format === 'excel' ? 'xlsx' : format;
      await adminApi.download(`/admin/knowledge/${knowledgeId}/export?format=${format}`, `${(detail?.name || 'knowledge')}_export.${ext}`);
    } catch (e) {
      alert('导出失败，请重试');
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center">
        <Loader2 size={32} className="animate-spin text-[var(--color-primary-dark)]" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center text-[var(--color-text-secondary)]">
        知识库不存在
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg)] p-6">
      <div className="mx-auto max-w-7xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <button onClick={() => router.push('/admin/knowledge')} className="flex items-center gap-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text)]">
              <ArrowLeft size={16} />
              返回
            </button>
            <div>
              <h1 className="text-xl font-bold text-[var(--color-text)]">{detail.name}</h1>
              <div className="flex items-center gap-2 mt-1">
                <StatusBadge status={detail.status} />
                <span className="text-xs text-[var(--color-text-tertiary)]">v{detail.version}</span>
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setImportOpen(true)} className="px-3 py-1.5 border border-[var(--color-border)] rounded-lg text-sm hover:bg-gray-50 flex items-center gap-2">
              <Upload size={16} /> 导入
            </button>
            <button onClick={() => handleExport('json')} className="px-3 py-1.5 border border-[var(--color-border)] rounded-lg text-sm hover:bg-gray-50 flex items-center gap-2">
              <FileJson size={16} /> 导出 JSON
            </button>
            {detail.status === 'draft' ? (
              <button onClick={handlePublish} className="px-3 py-1.5 bg-[var(--color-primary-dark)] text-white rounded-lg text-sm hover:opacity-90 flex items-center gap-2" style={{ display: 'inline-flex' }}>
                <Save size={16} /> 发布
              </button>
            ) : detail.status === 'published' ? (
              <button onClick={handleArchive} className="px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm hover:opacity-90 flex items-center gap-2" style={{ display: 'inline-flex' }}>
                归档
              </button>
            ) : (
              <span className="text-sm text-gray-400">已归档</span>
            )}
          </div>
        </div>

        {/* Main content: 2 columns */}
        <div className="grid grid-cols-4 gap-4">
          {/* Left: Skill list */}
          <div className="col-span-1 bg-white rounded-lg border border-[var(--color-border)] shadow-card p-4">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-sm">技能列表</h2>
              <button onClick={openNewSkillForm} className="p-1 hover:bg-gray-100 rounded" title="添加技能">
                <Plus size={16} />
              </button>
            </div>
            <div className="space-y-1">
              {detail.skills_data?.map((skill) => (
                <button
                  key={skill.id}
                  className={`w-full text-left px-3 py-2 rounded text-sm transition-colors ${selectedSkill === skill.id ? 'bg-[var(--color-primary-light)] text-[var(--color-primary-dark)] font-medium' : 'hover:bg-gray-50'}`}
                  onClick={() => setSelectedSkill(skill.id)}
                >
                  {skill.name}
                </button>
              ))}
              {(!detail.skills_data || detail.skills_data.length === 0) && (
                <p className="text-sm text-[var(--color-text-tertiary)] text-center py-8">暂无技能</p>
              )}
            </div>
          </div>

          {/* Right: Skill editor */}
          <div className="col-span-3 bg-white rounded-lg border border-[var(--color-border)] shadow-card p-6">
            {!activeSkill ? (
              <div className="flex flex-col items-center justify-center h-64 text-[var(--color-text-tertiary)]">
                <p>选择左侧技能进行编辑</p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Skill header */}
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">{activeSkill.name}</h2>
                    <p className="text-sm text-[var(--color-text-secondary)]">目标等级 L{activeSkill.target_level} · 优先级 {activeSkill.priority}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => openEditSkillForm(activeSkill)} className="px-3 py-1.5 border border-[var(--color-border)] rounded text-sm hover:bg-gray-50">编辑技能</button>
                    <button onClick={() => handleDeleteSkill(activeSkill.id)} className="px-3 py-1.5 border border-red-200 text-red-500 rounded text-sm hover:bg-red-50"><Trash2 size={14} /></button>
                  </div>
                </div>

                {/* Modules */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-medium text-sm">学习模块</h3>
                    <button onClick={openNewModuleForm} className="flex items-center gap-1 px-3 py-1.5 border border-[var(--color-border)] rounded text-sm hover:bg-gray-50">
                      <Plus size={14} /> 添加模块
                    </button>
                  </div>
                  <div className="space-y-2">
                    {activeSkill.modules?.map((mod) => (
                      <div key={mod.id} className="flex items-center justify-between p-3 bg-gray-50 rounded">
                        <span className="text-sm">{mod.title}</span>
                        <div className="flex gap-1">
                          <button onClick={() => openEditModuleForm(mod)} className="px-2 py-1 text-sm hover:bg-gray-100 rounded">编辑</button>
                          <button onClick={() => handleDeleteModule(mod.id)} className="px-2 py-1 text-sm text-red-500 hover:bg-red-50 rounded">删除</button>
                        </div>
                      </div>
                    ))}
                    {(!activeSkill.modules || activeSkill.modules.length === 0) && (
                      <p className="text-sm text-[var(--color-text-tertiary)] text-center py-4">暂无模块</p>
                    )}
                  </div>
                </div>

                {/* Assessment Scenarios */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-medium text-sm">测评场景</h3>
                    <button onClick={openNewQuestionForm} className="flex items-center gap-1 px-3 py-1.5 border border-[var(--color-border)] rounded text-sm hover:bg-gray-50">
                      <Plus size={14} /> 添加场景
                    </button>
                  </div>
                  <div className="space-y-2">
                    {activeSkill.bank?.map((q) => (
                      <div key={q.id} className="flex items-start justify-between p-3 bg-gray-50 rounded">
                        <div>
                          <p className="text-sm">{q.scene}</p>
                          <p className="text-xs text-[var(--color-text-tertiary)] mt-1">难度 L{q.difficulty}</p>
                        </div>
                        <div className="flex gap-1 shrink-0 ml-2">
                          <button onClick={() => openEditQuestionForm(q)} className="px-2 py-1 text-sm hover:bg-gray-100 rounded">编辑</button>
                          <button onClick={() => handleDeleteQuestion(q.id)} className="px-2 py-1 text-sm text-red-500 hover:bg-red-50 rounded">删除</button>
                        </div>
                      </div>
                    ))}
                    {(!activeSkill.bank || activeSkill.bank.length === 0) && (
                      <p className="text-sm text-[var(--color-text-tertiary)] text-center py-4">暂无测评场景</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Skill Form Dialog */}
      {skillFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-semibold mb-4">{editingSkill ? '编辑技能' : '添加技能'}</h2>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium block mb-1">技能名称</label>
                <input value={skillName} onChange={(e) => setSkillName(e.target.value)} placeholder="例如：Python编程" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">目标等级</label>
                <input type="number" min={1} max={5} value={skillLevel} onChange={(e) => setSkillLevel(Number(e.target.value))} className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">优先级</label>
                <input type="number" value={skillPriority} onChange={(e) => setSkillPriority(Number(e.target.value))} className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setSkillFormOpen(false); setEditingSkill(null); }} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-gray-50 text-sm">取消</button>
              <button onClick={handleSkillSave} disabled={saving} className="px-4 py-2 bg-[var(--color-primary-dark)] text-white rounded-lg hover:opacity-90 text-sm disabled:opacity-50 flex items-center gap-2">
                {saving && <Loader2 size={16} className="animate-spin" />}
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Module Form Dialog */}
      {moduleFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-semibold mb-4">{editingModule ? '编辑模块' : '添加模块'}</h2>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium block mb-1">模块ID</label>
                <input value={moduleId} onChange={(e) => setModuleId(e.target.value)} placeholder="例如：py_1" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">模块标题</label>
                <input value={moduleTitle} onChange={(e) => setModuleTitle(e.target.value)} placeholder="例如：语法与数据类型" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setModuleFormOpen(false); setEditingModule(null); }} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-gray-50 text-sm">取消</button>
              <button onClick={handleModuleSave} disabled={saving} className="px-4 py-2 bg-[var(--color-primary-dark)] text-white rounded-lg hover:opacity-90 text-sm disabled:opacity-50 flex items-center gap-2">
                {saving && <Loader2 size={16} className="animate-spin" />}
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Question Form Dialog */}
      {questionFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-semibold mb-4">添加测评场景</h2>
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium block mb-1">场景ID</label>
                <input value={questionId} onChange={(e) => setQuestionId(e.target.value)} placeholder="例如：q_1" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">场景描述</label>
                <input value={questionScene} onChange={(e) => setQuestionScene(e.target.value)} placeholder="描述测评场景" className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
              <div>
                <label className="text-sm font-medium block mb-1">难度</label>
                <input type="number" min={1} max={5} value={questionDifficulty} onChange={(e) => setQuestionDifficulty(Number(e.target.value))} className="w-full px-3 py-2 border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-light)]" />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setQuestionFormOpen(false); setEditingQuestion(null); }} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-gray-50 text-sm">取消</button>
              <button onClick={handleQuestionSave} disabled={saving} className="px-4 py-2 bg-[var(--color-primary-dark)] text-white rounded-lg hover:opacity-90 text-sm disabled:opacity-50 flex items-center gap-2">
                {saving && <Loader2 size={16} className="animate-spin" />}
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Dialog */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md">
            <h2 className="text-lg font-semibold mb-2">导入知识数据</h2>
            <p className="text-sm text-[var(--color-text-secondary)] mb-4">支持 .json, .xlsx, .csv, .yaml 格式。导入后将覆盖现有数据。</p>

            <div className="border-2 border-dashed border-[var(--color-border)] rounded-lg p-8 text-center">
              {importFile ? (
                <div className="space-y-2">
                  <p className="font-medium">{importFile.name}</p>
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
              <div className="space-y-2 bg-gray-50 rounded-lg p-4 mt-4">
                <p className="font-medium text-sm">导入结果</p>
                <p className="text-sm">技能数：{importResult.total_skills}</p>
                <p className="text-sm">模块数：{importResult.total_modules}</p>
                <p className="text-sm">测评场景：{importResult.total_questions}</p>
                {importResult.errors.length > 0 && (
                  <div className="text-sm text-red-600">
                    <p>错误：</p>
                    <ul className="list-disc list-inside">
                      {importResult.errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 mt-6">
              <button onClick={() => { setImportOpen(false); setImportFile(null); setImportResult(null); }} className="px-4 py-2 border border-[var(--color-border)] rounded-lg hover:bg-gray-50 text-sm">取消</button>
              <button onClick={handleImport} disabled={importing} className="px-4 py-2 bg-[var(--color-primary-dark)] text-white rounded-lg hover:opacity-90 text-sm disabled:opacity-50 flex items-center gap-2">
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

export default function KnowledgeDetailPage() {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-[#5B7496]">正在加载知识库详情…</p>}>
      <KnowledgeDetailInner />
    </Suspense>
  );
}
