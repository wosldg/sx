import type { AgentTask } from '@/types/agent';

// 粗版占位数据：智能体任务面板展示用，后续由后端工作流事件驱动替换
export const AGENT_TASKS: AgentTask[] = [
  {
    agentName: 'diagnosis',
    agentLabel: '学情诊断 Agent',
    taskName: '学情分析',
    status: 'completed',
    progress: 100,
    summary: '已定位本次答题的薄弱知识点：函数单调性。',
    reason: '根据答题记录与错题知识点统计综合判定',
    result: '薄弱考点: 函数单调性，错误类型: 公式误用',
    details: [
      { input: '错题知识点统计', output: '函数单调性错误率 62%', duration: '1.2s' },
      { input: '错误类型分布', output: '公式误用 3 次，计算失误 1 次', duration: '0.8s' },
    ],
  },
  {
    agentName: 'job-analysis',
    agentLabel: '出题 Agent',
    taskName: '试题生成',
    status: 'completed',
    progress: 100,
    summary: '已按考点与难度生成 5 道原创试题，等待审核。',
    result: '生成 5 题，难度 L2~L3',
    details: [
      { input: '考点: 函数单调性，难度: L2', output: '生成 3 道单选 + 2 道填空', duration: '2.1s' },
      { input: 'RAG 知识库检索', output: '召回 6 条考点与标准解法', duration: '0.4s' },
    ],
  },
  {
    agentName: 'path-planning',
    agentLabel: '组卷 Agent',
    taskName: '试卷组卷',
    status: 'pending',
    progress: 0,
    summary: '等待试题审核通过后开始组卷。',
    reason: '根据知识点覆盖与难度分布进行组卷',
  },
  {
    agentName: 'review',
    agentLabel: '审核 Agent',
    taskName: '试题预审',
    status: 'pending',
    progress: 0,
    summary: '等待试题生成完成后进行知识性、难度一致性预审。',
  },
];
