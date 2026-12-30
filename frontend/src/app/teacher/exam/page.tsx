"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import PageHeader from "@/components/common/PageHeader";
import { SegmentedTabs } from "@/components/common/ui-kit";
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
      <PageHeader
        title="出题组卷"
        description="题库优先、AI 补缺口智能成卷；生成结果可在「试卷管理」中审核、发布到班级。"
      />

      <SegmentedTabs items={TABS} value={tab} onChange={switchTab} />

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
    <Suspense fallback={<p role="status" className="text-sm text-[#5B7496]">正在加载组卷工作台…</p>}>
      <ExamPageInner />
    </Suspense>
  );
}
