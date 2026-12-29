"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import PaperComposePanel from "@/components/teacher/PaperComposePanel";
import PaperManagePanel from "@/components/teacher/PaperManagePanel";

type TabKey = "paper" | "papers";

const TABS: { key: TabKey; label: string }[] = [
  { key: "paper", label: "智能组卷" },
  { key: "papers", label: "试卷管理" },
];

function ExamPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: TabKey = tabParam === "papers" ? "papers" : "paper";
  const [focusPaperId, setFocusPaperId] = useState<string | null>(null);

  function switchTab(next: TabKey) {
    router.replace(`/teacher/exam?tab=${next}`);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#25584B]">出题组卷</h1>
        <p className="mt-1 text-sm text-[#7A9A92]">
          题库优先、AI 补缺口智能成卷；生成结果可在「试卷管理」中审核、发布到班级。
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#e6ede8] pb-2">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => switchTab(item.key)}
            className={`rounded-xl px-4 py-2 text-sm transition-colors ${
              tab === item.key
                ? "bg-[#5a9e8e] font-medium text-white"
                : "text-[#3A6B5E] hover:bg-[#f0f4ef]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "paper" && (
        <PaperComposePanel
          onViewPaper={(paperId) => {
            setFocusPaperId(paperId);
            switchTab("papers");
          }}
        />
      )}
      {tab === "papers" && <PaperManagePanel focusPaperId={focusPaperId} />}
    </div>
  );
}

export default function TeacherExamPage() {
  return (
    <Suspense fallback={<p className="text-sm text-[#7A9A92]">加载中…</p>}>
      <ExamPageInner />
    </Suspense>
  );
}
