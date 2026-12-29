"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import * as questionApi from "@/lib/api/question";
import MathText from "@/components/common/MathText";
import StructureCheckCard from "@/components/teacher/StructureCheckCard";
import type {
  KnowledgePointStockItem,
  PaperOut,
  QuestionType,
  TextbookTree,
} from "@/lib/api/question";

const DIFFICULTY_META: { key: string; label: string }[] = [
  { key: "L1", label: "基础" },
  { key: "L2", label: "提升" },
  { key: "L3", label: "高考仿真" },
  { key: "L4", label: "学科竞赛" },
];

const SCENE_TEMPLATES: {
  value: string;
  count: number;
  ratio: Record<string, number>;
  ratioText: string;
}[] = [
  {
    value: "日常练习",
    count: 10,
    ratio: { L1: 7, L2: 3, L3: 0, L4: 0 },
    ratioText: "基础 7 : 提升 3",
  },
  {
    value: "单元检测",
    count: 15,
    ratio: { L1: 5, L2: 4, L3: 1, L4: 0 },
    ratioText: "基础 5 : 提升 4 : 仿真 1",
  },
  {
    value: "高考模拟",
    count: 19,
    ratio: { L1: 3, L2: 4, L3: 3, L4: 0 },
    ratioText: "基础 3 : 提升 4 : 仿真 3",
  },
  {
    value: "竞赛训练",
    count: 10,
    ratio: { L1: 1, L2: 3, L3: 4, L4: 2 },
    ratioText: "基础 1 : 提升 3 : 仿真 4 : 竞赛 2",
  },
];

const GRID_TYPES: QuestionType[] = ["单选", "多选", "填空", "解答"];

const DEFAULT_SCORES: Record<string, number> = { L1: 5, L2: 5, L3: 10, L4: 12 };

const EMPTY_GRID: Record<string, Record<string, string>> = {};

const SOURCE_MODES: { value: "new" | "hybrid" | "fast"; label: string; desc: string }[] = [
  { value: "hybrid", label: "混合组卷（推荐）", desc: "题库优先抽题，缺口由 AI 补充" },
  { value: "fast", label: "极速组卷（纯题库）", desc: "只从题库抽题，秒级出卷" },
  { value: "new", label: "新题组卷（AI 优先）", desc: "AI 现场命题，失败自动题库补位" },
];

type ComposeMode = "unit" | "points" | "contest";

function isContestPoint(p: { theme?: string | null; point_code: string }): boolean {
  return Boolean(p.theme?.includes("竞赛")) || p.point_code.startsWith("H-T9");
}

function StepBadge({ index }: { index: number }) {
  return (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5a9e8e] text-base font-bold text-white">
      {index}
    </span>
  );
}

export default function PaperComposePanel({
  onViewPaper,
}: {
  onViewPaper?: (paperId: string) => void;
}) {
  const [composeMode, setComposeMode] = useState<ComposeMode>("unit");
  const [title, setTitle] = useState("单元检测卷");
  const [scene, setScene] = useState("单元检测");
  const [questionCount, setQuestionCount] = useState(15);
  const [ratio, setRatio] = useState<Record<string, number>>(SCENE_TEMPLATES[1].ratio);

  const [catalog, setCatalog] = useState<KnowledgePointStockItem[]>([]);
  const [tree, setTree] = useState<TextbookTree | null>(null);
  const [edition, setEdition] = useState("");
  const [book, setBook] = useState("");
  const [chapter, setChapter] = useState("");
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);

  const [pointQuery, setPointQuery] = useState("");
  const [themeFilter, setThemeFilter] = useState("");

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState<"new" | "hybrid" | "fast">("hybrid");
  const [scores, setScores] = useState<Record<string, number>>({ ...DEFAULT_SCORES });
  const [typeGrid, setTypeGrid] = useState<Record<string, Record<string, string>>>({ ...EMPTY_GRID });

  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<PaperOut | null>(null);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await questionApi.listKnowledgePoints({ limit: 500 });
      setCatalog(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载知识点失败");
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await questionApi.getTextbookTree(edition || undefined);
        if (cancelled) return;
        setTree(res);
        if (!edition && res.edition) setEdition(res.edition);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "加载教材目录失败");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [edition]);

  const catalogMap = useMemo(() => new Map(catalog.map((p) => [p.point_code, p])), [catalog]);

  const themes = useMemo(
    () =>
      Array.from(
        new Set(
          catalog
            .filter((p) => !isContestPoint(p))
            .map((p) => p.theme)
            .filter((t): t is string => Boolean(t)),
        ),
      ),
    [catalog],
  );

  const filteredCatalog = useMemo(() => {
    const kw = pointQuery.trim().toLowerCase();
    return catalog
      .filter((p) => {
        if (composeMode === "contest") {
          if (!isContestPoint(p)) return false;
        } else {
          if (isContestPoint(p)) return false;
          if (themeFilter && p.theme !== themeFilter) return false;
        }
        if (!kw) return true;
        return p.name.toLowerCase().includes(kw) || p.point_code.toLowerCase().includes(kw);
      })
      .slice(0, 80);
  }, [catalog, pointQuery, themeFilter, composeMode]);

  const currentBook = useMemo(
    () => tree?.books.find((b) => b.book === book) ?? null,
    [tree, book],
  );
  const currentChapter = useMemo(
    () => currentBook?.chapters.find((c) => c.chapter === chapter) ?? null,
    [currentBook, chapter],
  );

  function handleEditionChange(next: string) {
    setEdition(next);
    setBook("");
    setChapter("");
    setSelectedCodes([]);
  }

  function handleBookChange(next: string) {
    setBook(next);
    setChapter("");
  }

  function handleChapterChange(next: string) {
    setChapter(next);
    const ch = currentBook?.chapters.find((c) => c.chapter === next);
    // 追加式选择：切换册/章不清空已选，便于高考模拟跨册组合知识点
    if (ch) addCodes(ch.sections.flatMap((s) => s.points.map((p) => p.point_code)));
  }

  function addCodes(codes: string[]) {
    setSelectedCodes((prev) => Array.from(new Set([...prev, ...codes])));
  }

  function removeCodes(codes: string[]) {
    setSelectedCodes((prev) => prev.filter((c) => !codes.includes(c)));
  }

  function bookPointCodes(target: { chapters: { sections: { points: { point_code: string }[] }[] }[] }): string[] {
    return target.chapters.flatMap((c) =>
      c.sections.flatMap((s) => s.points.map((p) => p.point_code)),
    );
  }

  function editionPointCodes(): string[] {
    return (tree?.books ?? []).flatMap((b) => bookPointCodes(b));
  }

  function toggleCode(code: string) {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  }

  function toggleSection(sectionPoints: string[]) {
    const allSelected = sectionPoints.every((code) => selectedCodes.includes(code));
    setSelectedCodes((prev) => {
      if (allSelected) return prev.filter((c) => !sectionPoints.includes(c));
      const merged = new Set(prev);
      sectionPoints.forEach((c) => merged.add(c));
      return Array.from(merged);
    });
  }

  function applyTemplate(value: string) {
    const tpl = SCENE_TEMPLATES.find((t) => t.value === value);
    if (!tpl) return;
    setScene(tpl.value);
    setQuestionCount(tpl.count);
    setRatio({ ...tpl.ratio });
  }

  function handleComposeMode(next: ComposeMode) {
    if (next === composeMode) return;
    setComposeMode(next);
    setSelectedCodes([]);
    setPointQuery("");
    setThemeFilter("");
    if (next === "contest") applyTemplate("竞赛训练");
  }

  function resetAdvanced() {
    const tpl = SCENE_TEMPLATES.find((t) => t.value === scene) ?? SCENE_TEMPLATES[1];
    setRatio({ ...tpl.ratio });
    setSourceMode("hybrid");
    setScores({ ...DEFAULT_SCORES });
    setTypeGrid({ ...EMPTY_GRID });
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    setResult(null);
    setProgress({ done: 0, total: 0 });
    if (!title.trim()) {
      setError("请填写试卷标题");
      return;
    }
    if (selectedCodes.length === 0) {
      setError("请先选择知识点（按教材章节 / 自由选知识点 / 竞赛）");
      return;
    }
    setGenerating(true);
    try {
      const typeDiffGrid: Record<string, Record<string, number>> = {};
      for (const t of GRID_TYPES) {
        for (const d of DIFFICULTY_META) {
          const n = Math.floor(Number(typeGrid[t]?.[d.key] ?? 0));
          if (n > 0) {
            (typeDiffGrid[t] ??= {})[d.key] = (typeDiffGrid[t]?.[d.key] ?? 0) + n;
          }
        }
      }
      const task = await questionApi.quickGeneratePaper({
        title: title.trim(),
        scene,
        point_codes: selectedCodes,
        question_count: questionCount,
        difficulty_ratio: ratio,
        source_mode: sourceMode,
        type_diff_grid: Object.keys(typeDiffGrid).length > 0 ? typeDiffGrid : undefined,
        level_config: Object.fromEntries(
          DIFFICULTY_META.map((d) => [d.key, { score: scores[d.key] ?? 5 }]),
        ),
      });
      setProgress({ done: task.done, total: task.total });
      const deadline = Date.now() + 5 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const t = await questionApi.getPaperTask(task.task_id);
        setProgress({ done: t.done, total: t.total });
        if (t.status === "done" && t.paper_id) {
          const paper = await questionApi.getPaper(t.paper_id);
          setResult(paper);
          const aiCount = paper.items.filter((i) => i.source === "ai_generated").length;
          const bankCount = paper.items.length - aiCount;
          const pending = paper.items.filter((i) => i.review_status !== "approved").length;
          let msg = `已生成试卷「${paper.title}」，共 ${paper.items.length} 题（AI 生成 ${aiCount} 题、题库补位 ${bankCount} 题），总分 ${paper.total_score} 分`;
          const check = paper.structure?.structure_check;
          if (check) {
            msg += check.passed
              ? "；结构校验通过"
              : `；结构校验有 ${check.issues.length} 项待优化`;
            if ((check.repaired ?? 0) > 0) msg += `（已自动补题/换题 ${check.repaired} 处）`;
          }
          if (pending > 0) msg += `；含 ${pending} 道待审核题，可在试卷管理中审核`;
          setMessage(msg);
          break;
        }
        if (t.status === "failed") {
          setError(t.error || "组卷失败，请稍后重试");
          break;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "组卷失败");
    } finally {
      setGenerating(false);
    }
  }

  const inputCls =
    "w-full rounded-xl border border-[#d9e5e0] bg-white px-3 py-2.5 text-base outline-none focus:border-[#5a9e8e]";

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="rounded-xl bg-[#FDE8E0] px-4 py-4 text-base text-[#C0563E]">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-xl bg-[#e8f5f1] px-4 py-4 text-base text-[#25584B]">{message}</p>
      )}

      <form onSubmit={handleGenerate} className="space-y-6 rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
        {/* 第一步：选场景 */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <StepBadge index={1} />
            <h2 className="text-lg font-semibold text-[#25584B]">选择使用场景</h2>
            <span className="text-sm text-[#7A9A92]">点一下即可，系统自动配好题量和难度比例</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SCENE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.value}
                type="button"
                onClick={() => applyTemplate(tpl.value)}
                className={`rounded-xl border-2 px-4 py-3 text-left transition-colors ${
                  scene === tpl.value
                    ? "border-[#5a9e8e] bg-[#e8f5f1] text-[#25584B]"
                    : "border-[#e6ede8] text-[#3A6B5E] hover:bg-[#f5f7f3]"
                }`}
              >
                <div className="text-base font-semibold">{tpl.value}</div>
                <div className="mt-1 text-sm text-[#7A9A92]">
                  {tpl.count} 题 · {tpl.ratioText}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 第二步：选知识范围 */}
        <section className="space-y-3 border-t border-[#eef4f1] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StepBadge index={2} />
              <h2 className="text-lg font-semibold text-[#25584B]">选择知识范围</h2>
            </div>
            <div className="flex gap-2">
              {(
                [
                  { value: "unit", label: "按教材章节" },
                  { value: "points", label: "自由选知识点" },
                  { value: "contest", label: "竞赛" },
                ] as { value: ComposeMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleComposeMode(opt.value)}
                  className={`rounded-lg px-4 py-2 text-sm transition-colors ${
                    composeMode === opt.value
                      ? "bg-[#5a9e8e] text-white"
                      : "border border-[#d9e5e0] text-[#3A6B5E] hover:bg-[#f5f7f3]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {composeMode === "unit" && (
            <div className="space-y-3 rounded-xl border border-[#eef4f1] bg-[#fbfdfc] p-4">
              <div className="grid gap-3 md:grid-cols-3">
                <label>
                  <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">① 教材版本</span>
                  <select
                    className={inputCls}
                    value={edition}
                    onChange={(e) => handleEditionChange(e.target.value)}
                  >
                    {(tree?.editions ?? []).map((ed) => (
                      <option key={ed.code} value={ed.code}>
                        {ed.name}（{ed.point_count} 考点）
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">② 册</span>
                  <select
                    className={inputCls}
                    value={book}
                    onChange={(e) => handleBookChange(e.target.value)}
                  >
                    <option value="">请选择</option>
                    {(tree?.books ?? []).map((b) => (
                      <option key={b.book} value={b.book}>
                        {b.book}（{b.chapters.length} 章）
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-sm font-medium text-[#3A6B5E]">③ 章（单元）</span>
                  <select
                    className={inputCls}
                    value={chapter}
                    onChange={(e) => handleChapterChange(e.target.value)}
                    disabled={!book}
                  >
                    <option value="">请选择</option>
                    {(currentBook?.chapters ?? []).map((c) => (
                      <option key={c.chapter} value={c.chapter}>
                        {c.chapter}（{c.point_count} 考点）
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-[#7A9A92]">快捷选择：</span>
                <button
                  type="button"
                  disabled={!currentBook}
                  onClick={() => currentBook && addCodes(bookPointCodes(currentBook))}
                  className="rounded-lg border border-[#d9e5e0] bg-white px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-50"
                >
                  全选本册（{currentBook?.point_count ?? 0}）
                </button>
                <button
                  type="button"
                  disabled={!currentBook}
                  onClick={() => currentBook && removeCodes(bookPointCodes(currentBook))}
                  className="rounded-lg border border-[#d9e5e0] bg-white px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-50"
                >
                  取消本册
                </button>
                <button
                  type="button"
                  onClick={() => addCodes(editionPointCodes())}
                  className="rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1]"
                >
                  全选本版本（{editionPointCodes().length}）
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCodes([])}
                  className="rounded-lg border border-[#d9e5e0] bg-white px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                >
                  清空已选
                </button>
              </div>
              <p className="text-xs text-[#7A9A92]">
                可切换不同「册」分别勾选，已选考点会保留，支持跨册组合；高考模拟建议跨册选择知识点，或直接点「全选本版本」。
              </p>
              {currentChapter && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-[#7A9A92]">节（点击整节选中/取消）：</span>
                    {currentChapter.sections.map((sec) => {
                      const codes = sec.points.map((p) => p.point_code);
                      const allSelected = codes.every((c) => selectedCodes.includes(c));
                      return (
                        <button
                          key={sec.section}
                          type="button"
                          onClick={() => toggleSection(codes)}
                          className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
                            allSelected
                              ? "bg-[#e8f5f1] text-[#4a8e7e]"
                              : "border border-[#d9e5e0] text-[#7A9A92]"
                          }`}
                        >
                          {sec.section}（{sec.points.length}）
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {currentChapter.sections.flatMap((sec) =>
                      sec.points.map((p) => {
                        const active = selectedCodes.includes(p.point_code);
                        return (
                          <button
                            key={p.point_code}
                            type="button"
                            onClick={() => toggleCode(p.point_code)}
                            className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                              active
                                ? "bg-[#5a9e8e] text-white"
                                : "border border-[#d9e5e0] text-[#3A6B5E] hover:bg-[#f5f7f3]"
                            }`}
                            title={p.point_code}
                          >
                            {p.name}
                          </button>
                        );
                      }),
                    )}
                  </div>
                </>
              )}
              {!tree?.books?.length && (
                <p className="text-base text-[#7A9A92]">暂无教材映射数据，请先执行教材映射导入脚本。</p>
              )}
            </div>
          )}

          {composeMode === "points" && (
            <div className="space-y-3 rounded-xl border border-[#eef4f1] bg-[#fbfdfc] p-4">
              <div className="grid gap-3 md:grid-cols-2">
                <input
                  className={inputCls}
                  placeholder="输入知识点名称搜索，如：集合、函数单调性"
                  value={pointQuery}
                  onChange={(e) => setPointQuery(e.target.value)}
                />
                <select className={inputCls} value={themeFilter} onChange={(e) => setThemeFilter(e.target.value)}>
                  <option value="">全部知识模块</option>
                  {themes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredCatalog.length === 0}
                  onClick={() => addCodes(filteredCatalog.map((p) => p.point_code))}
                  className="rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1] disabled:opacity-50"
                >
                  全选当前结果（{filteredCatalog.length}）
                </button>
                <button
                  type="button"
                  disabled={filteredCatalog.length === 0}
                  onClick={() => removeCodes(filteredCatalog.map((p) => p.point_code))}
                  className="rounded-lg border border-[#d9e5e0] bg-white px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3] disabled:opacity-50"
                >
                  取消当前结果
                </button>
                <span className="text-xs text-[#7A9A92]">
                  可跨知识模块/跨册勾选，高考模拟可直接选多个模块组合。
                </span>
              </div>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-[#eef4f1] bg-white p-2">
                {filteredCatalog.length === 0 ? (
                  <p className="p-3 text-base text-[#7A9A92]">没有找到匹配的知识点。</p>
                ) : (
                  <ul className="grid gap-1 md:grid-cols-2">
                    {filteredCatalog.map((p) => {
                      const active = selectedCodes.includes(p.point_code);
                      return (
                        <li key={p.point_code}>
                          <button
                            type="button"
                            onClick={() => toggleCode(p.point_code)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-base transition-colors ${
                              active ? "bg-[#e8f5f1] text-[#25584B]" : "hover:bg-[#f5f7f3] text-[#3A6B5E]"
                            }`}
                          >
                            <span className="font-medium">{p.name}</span>
                            {active && <span className="text-sm text-[#4a8e7e]">已选</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

          {composeMode === "contest" && (
            <div className="space-y-3 rounded-xl border border-[#eef4f1] bg-[#fbfdfc] p-4">
              <p className="text-sm text-[#7A9A92]">
                竞赛拓展考点（T9 竞赛拓展，共 {catalog.filter(isContestPoint).length} 个），独立于教材章节；选择后将按「竞赛训练」场景组卷。
              </p>
              <input
                className={inputCls}
                placeholder="输入竞赛考点名称搜索，如：柯西不等式、函数方程、圆幂定理"
                value={pointQuery}
                onChange={(e) => setPointQuery(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredCatalog.length === 0}
                  onClick={() => addCodes(filteredCatalog.map((p) => p.point_code))}
                  className="rounded-lg border border-[#5a9e8e] bg-white px-3 py-1.5 text-xs text-[#25584B] hover:bg-[#e8f5f1] disabled:opacity-50"
                >
                  全选当前结果（{filteredCatalog.length}）
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCodes([])}
                  className="rounded-lg border border-[#d9e5e0] bg-white px-3 py-1.5 text-xs text-[#3A6B5E] hover:bg-[#f5f7f3]"
                >
                  清空已选
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto rounded-xl border border-[#eef4f1] bg-white p-2">
                {filteredCatalog.length === 0 ? (
                  <p className="p-3 text-base text-[#7A9A92]">没有找到匹配的竞赛考点。</p>
                ) : (
                  <ul className="grid gap-1 md:grid-cols-2">
                    {filteredCatalog.map((p) => {
                      const active = selectedCodes.includes(p.point_code);
                      return (
                        <li key={p.point_code}>
                          <button
                            type="button"
                            onClick={() => toggleCode(p.point_code)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-base transition-colors ${
                              active
                                ? "bg-[#e8f5f1] text-[#25584B]"
                                : "text-[#3A6B5E] hover:bg-[#f5f7f3]"
                            }`}
                          >
                            <span className="font-medium">{p.name}</span>
                            {active && <span className="text-sm text-[#4a8e7e]">已选</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

          <p className="text-sm text-[#7A9A92]">
            已选 <span className="font-semibold text-[#25584B]">{selectedCodes.length}</span> 个知识点
            {selectedCodes.length > 0 && (composeMode === "points" || composeMode === "contest")
              ? `：${selectedCodes
                  .slice(0, 6)
                  .map((c) => catalogMap.get(c)?.name ?? c)
                  .join("、")}${selectedCodes.length > 6 ? " 等" : ""}`
              : ""}
          </p>
        </section>

        {/* 第三步：确认标题和题量 */}
        <section className="space-y-3 border-t border-[#eef4f1] pt-5">
          <div className="flex items-center gap-2">
            <StepBadge index={3} />
            <h2 className="text-lg font-semibold text-[#25584B]">填写试卷标题和题量</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label>
              <span className="mb-1 block text-base font-medium text-[#3A6B5E]">试卷标题</span>
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              <span className="mb-1 block text-base font-medium text-[#3A6B5E]">总题量</span>
              <input
                type="number"
                min={1}
                max={50}
                className={inputCls}
                value={questionCount}
                onChange={(e) => setQuestionCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              />
            </label>
          </div>
        </section>

        {/* 高级设置（默认收起，功能完整保留） */}
        <section className="rounded-xl border border-[#eef4f1] bg-[#fbfdfc] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className="text-base font-medium text-[#3A6B5E] hover:text-[#25584B]"
            >
              {advancedOpen ? "收起高级设置 ▾" : "高级设置（难度比例 / 题型分布 / 题目来源）▸"}
            </button>
            <span className="text-sm text-[#7A9A92]">不展开也能正常生成，使用场景默认配置</span>
          </div>

          {advancedOpen && (
            <div className="mt-4 space-y-5 border-t border-[#eef4f1] pt-4">
              <div className="space-y-2">
                <h3 className="text-base font-medium text-[#3A6B5E]">难度比例</h3>
                <div className="grid gap-3 sm:grid-cols-4">
                  {DIFFICULTY_META.map((d) => (
                    <label key={d.key}>
                      <span className="mb-1 block text-sm text-[#7A9A92]">{d.label}</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        className={inputCls}
                        value={ratio[d.key] ?? 0}
                        onChange={(e) =>
                          setRatio((prev) => ({
                            ...prev,
                            [d.key]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <p className="text-xs text-[#7A9A92]">按权重比例分配总题量，填 0 表示不出该难度。</p>
              </div>

              <div className="space-y-2">
                <h3 className="text-base font-medium text-[#3A6B5E]">题目来源</h3>
                <div className="grid gap-2 md:grid-cols-3">
                  {SOURCE_MODES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSourceMode(opt.value)}
                      className={`rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                        sourceMode === opt.value
                          ? "border-[#5a9e8e] bg-[#e8f5f1] text-[#25584B]"
                          : "border-[#e9efe9] bg-white text-[#3A6B5E] hover:bg-[#f5f7f3]"
                      }`}
                    >
                      <div className="font-medium">{opt.label}</div>
                      <div className="mt-0.5 text-xs text-[#7A9A92]">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-base font-medium text-[#3A6B5E]">题型 × 难度 分布</h3>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-[#7A9A92]">
                        <th className="py-2 pr-3">题型</th>
                        {DIFFICULTY_META.map((d) => (
                          <th key={d.key} className="py-2 pr-3">
                            {d.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {GRID_TYPES.map((t) => (
                        <tr key={t} className="border-t border-[#eef4f1]">
                          <td className="py-2 pr-3 font-medium text-[#25584B]">{t}</td>
                          {DIFFICULTY_META.map((d) => (
                            <td key={d.key} className="py-2 pr-3">
                              <input
                                type="number"
                                min={0}
                                max={50}
                                placeholder="自动"
                                className="w-20 rounded-lg border border-[#d9e5e0] bg-white px-2 py-1.5 text-sm outline-none placeholder:text-[#b7c9c2]"
                                value={typeGrid[t]?.[d.key] ?? ""}
                                onChange={(e) =>
                                  setTypeGrid((prev) => ({
                                    ...prev,
                                    [t]: {
                                      ...prev[t],
                                      [d.key]: e.target.value,
                                    },
                                  }))
                                }
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-[#7A9A92]">
                  留空的格子由系统按场景自动分配（难题会进单选末位、简单题会进解答）；填入数字的格子按你指定的题数出，其余题量自动补齐。
                </p>
              </div>

              <div className="space-y-2">
                <h3 className="text-base font-medium text-[#3A6B5E]">各难度每题分值</h3>
                <div className="grid gap-3 sm:grid-cols-4">
                  {DIFFICULTY_META.map((d) => (
                    <label key={d.key}>
                      <span className="mb-1 block text-sm text-[#7A9A92]">{d.label}</span>
                      <input
                        type="number"
                        min={1}
                        step={0.5}
                        className={inputCls}
                        value={scores[d.key] ?? 5}
                        onChange={(e) =>
                          setScores((prev) => ({
                            ...prev,
                            [d.key]: Number(e.target.value) || 1,
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={resetAdvanced}
                className="rounded-lg border border-[#d9e5e0] bg-white px-3 py-1.5 text-sm text-[#3A6B5E] hover:bg-[#f5f7f3]"
              >
                恢复场景默认设置
              </button>
            </div>
          )}
        </section>

        {/* 第四步：生成 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eef4f1] pt-5">
          <span className="text-sm text-[#7A9A92]">
            预计 {questionCount} 题。默认题库优先抽题、缺口由 AI 补充；AI 生成题默认待审核，未通过时自动降级题库补位。
          </span>
          <button
            type="submit"
            disabled={generating}
            className="rounded-xl bg-[#5a9e8e] px-8 py-3 text-base font-semibold text-white hover:bg-[#4a8e7e] disabled:opacity-60"
          >
            {generating
              ? progress.total > 0
                ? `生成中 ${progress.done}/${progress.total}…`
                : "生成中…"
              : "一键生成试卷"}
          </button>
        </div>

        {generating && progress.total > 0 && (
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#eef4f1]">
            <div
              className="h-full rounded-full bg-[#5a9e8e] transition-all"
              style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
            />
          </div>
        )}
      </form>

      {result && (
        <section className="space-y-4 rounded-2xl border border-[#e6ede8] bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-[#25584B]">
              生成结果：{result.title}（{result.items.length} 题 · {result.total_score} 分）
            </h2>
            {onViewPaper && (
              <button
                type="button"
                onClick={() => onViewPaper(result.id)}
                className="rounded-lg bg-[#5a9e8e] px-4 py-2 text-sm font-medium text-white hover:bg-[#4a8e7e]"
              >
                到「试卷管理」审核 / 发布
              </button>
            )}
          </div>

          {result.structure?.structure_check && (
            <StructureCheckCard check={result.structure.structure_check} />
          )}

          <ol className="space-y-3">
            {result.items.map((item) => (
              <li key={`${item.question_id}-${item.order_index}`} className="rounded-xl border border-[#eef4f1] p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-[#7A9A92]">
                  <span className="font-medium text-[#25584B]">第 {item.order_index} 题</span>
                  <span className="rounded-full bg-[#e8f5f1] px-2 py-0.5 text-[#4a8e7e]">
                    {item.question_type}
                  </span>
                  <span className="rounded-full bg-[#f5f7f3] px-2 py-0.5">{item.difficulty}</span>
                  <span>{item.score} 分</span>
                  {item.point_code && <span>{item.point_code}</span>}
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      item.source === "ai_generated"
                        ? "bg-[#FFF3E0] text-[#B26A00]"
                        : "bg-[#f5f7f3] text-[#7A9A92]"
                    }`}
                  >
                    {item.source === "ai_generated" ? "AI 生成" : "题库"}
                  </span>
                  {item.review_status !== "approved" && (
                    <span className="rounded-full bg-[#FDE8E0] px-2 py-0.5 text-[#C0563E]">
                      待审核
                    </span>
                  )}
                </div>
                <MathText
                  className="whitespace-pre-wrap text-base text-[#25584B]"
                  text={item.stem}
                />
                {(item.answer || item.solution) && (
                  <details className="mt-2 text-sm text-[#7A9A92]">
                    <summary className="cursor-pointer select-none">查看答案与解析</summary>
                    {item.answer && (
                      <p className="mt-1 text-[#3A6B5E]">
                        答案：<MathText text={item.answer} />
                      </p>
                    )}
                    {item.solution && (
                      <MathText
                        className="mt-1 block whitespace-pre-wrap text-[#3A6B5E]"
                        text={item.solution}
                      />
                    )}
                  </details>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
