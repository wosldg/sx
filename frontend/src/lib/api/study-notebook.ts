import * as agentTutorApi from "./agentTutor";
import * as correctionApi from "./correction";

export type StudyNotebookSource = "notebook" | "agent";

export interface StudyNotebookItem {
  id: string;
  source: StudyNotebookSource;
  source_label: string;
  topic: string;
  point_code?: string;
  question: string;
  /** 题型（单选/多选/填空/解答） */
  question_type?: string;
  /** 选择题选项 */
  options?: string[];
  error_type?: string;
  /** 诊断收录来源的原始提交记录 ID（有则可直接复用该提交做逐步诊断） */
  submission_id?: string;
  /** 学生当时的作答内容（作业批改取逐题作答，诊断收录取识别文本） */
  student_answer?: string;
  created_at?: string;
  mastered: boolean;
}

/**
 * 汇总当前学生的两个错题来源：
 * - notebook：批改 / 错题诊断收录的错题（/notebook）
 * - agent：智能辅导「收录错题本」收录的错题（/tutor/agent/error-book）
 * 任一来源失败不影响另一来源展示。
 */
export async function listStudyNotebookItems(): Promise<StudyNotebookItem[]> {
  const [notebookRes, agentRes] = await Promise.allSettled([
    correctionApi.listNotebook({ limit: 200 }),
    agentTutorApi.listErrorBook(),
  ]);

  const items: StudyNotebookItem[] = [];

  if (notebookRes.status === "fulfilled") {
    for (const item of notebookRes.value.items ?? []) {
      const diagnosis = item.diagnosis ?? {};
      const sourceTag = diagnosis.source === "homework_grading" ? "作业批改收录" : "错题诊断收录";
      items.push({
        id: String(item.id),
        source: "notebook",
        source_label: sourceTag,
        topic: item.point_code || item.error_type || "未标注考点",
        point_code: item.point_code || undefined,
        question: item.question_text || "",
        question_type: item.question_type || undefined,
        options: item.options && item.options.length > 0 ? item.options : undefined,
        error_type: item.error_type || undefined,
        submission_id: item.submission_id || undefined,
        student_answer: item.student_answer?.trim() || undefined,
        created_at: item.created_at,
        mastered: Boolean(item.mastered),
      });
    }
  }

  if (agentRes.status === "fulfilled") {
    for (const item of agentRes.value.data?.errors ?? []) {
      items.push({
        id: String(item.id ?? ""),
        source: "agent",
        source_label: "智能辅导收录",
        topic: item.topic || "未标注考点",
        question: item.question || "",
        error_type: item.error_type,
        student_answer: item.student_answer?.trim() || undefined,
        created_at: item.created_at,
        mastered: Boolean(item.mastered),
      });
    }
  }

  if (
    notebookRes.status === "rejected" &&
    agentRes.status === "rejected"
  ) {
    const reason = notebookRes.reason;
    throw reason instanceof Error ? reason : new Error("加载错题本失败");
  }

  return items.sort((a, b) => {
    const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
    return tb - ta;
  });
}
