'use client';

import { create } from 'zustand';
import type { AgentTask } from '@/types/agent';
import { AGENT_TASKS } from '@/lib/mock-data';

interface AgentState {
  tasks: AgentTask[];
  expanded: boolean;
  viewMode: 'simple' | 'detailed' | 'developer';
  simulationTimers: NodeJS.Timeout[];

  setExpanded: (expanded: boolean) => void;
  toggleExpanded: () => void;
  setViewMode: (mode: 'simple' | 'detailed' | 'developer') => void;
  updateTaskStatus: (agentName: string, status: AgentTask['status'], progress: number, summary?: string) => void;
  updateTask: (agentName: string, updates: Partial<AgentTask>) => void;
  startPathPlanningSimulation: () => void;
  completePathPlanning: () => void;
  startReviewSimulation: () => void;
  cleanupTimers: () => void;
  reset: () => void;
}

export const useAgentStore = create<AgentState>((set, get) => ({
  tasks: AGENT_TASKS,
  expanded: false,
  viewMode: 'simple',
  simulationTimers: [],

  setExpanded: (expanded) => set({ expanded }),
  toggleExpanded: () => set({ expanded: !get().expanded }),
  setViewMode: (viewMode) => set({ viewMode }),

  updateTaskStatus: (agentName, status, progress, summary) => {
    const tasks = get().tasks.map(t =>
      t.agentName === agentName ? { ...t, status, progress, summary: summary || t.summary } : t
    );
    set({ tasks });
  },

  updateTask: (agentName, updates) => {
    const tasks = get().tasks.map(t =>
      t.agentName === agentName ? { ...t, ...updates } : t
    );
    set({ tasks });
  },

  startPathPlanningSimulation: () => {
    // 先设置为运行状态
    get().updateTaskStatus('path-planning', 'running', 0, '正在初始化路径规划...');

    // 清除之前的定时器
    const timers = get().simulationTimers;
    timers.forEach(t => clearTimeout(t));

    // 模拟进度更新
    const timer1 = setTimeout(() => {
      get().updateTaskStatus('path-planning', 'running', 30, '正在分析岗位技能之间的前置依赖关系...');
    }, 500);

    const timer2 = setTimeout(() => {
      get().updateTaskStatus('path-planning', 'running', 55, '正在计算能力缺口并匹配学习内容...');
    }, 1500);

    const timer3 = setTimeout(() => {
      get().updateTaskStatus('path-planning', 'running', 80, '正在优化学习路径结构并生成学习计划...');
    }, 2500);

    const timer4 = setTimeout(() => {
      get().completePathPlanning();
    }, 3500);

    set({ simulationTimers: [timer1, timer2, timer3, timer4] });
  },

  completePathPlanning: () => {
    get().updateTask('path-planning', {
      status: 'completed',
      progress: 100,
      summary: '已生成完整的学习路径，包含 4 个学习阶段和 7 个核心节点。',
      result: '路径生成完成: 4 阶段, 7 节点',
      completedAt: new Date().toISOString(),
    });

    // 完成后启动审核 Agent
    get().startReviewSimulation();
  },

  startReviewSimulation: () => {
    // 先更新审核 Agent 为运行状态
    get().updateTask('review', {
      status: 'running',
      progress: 0,
      summary: '正在审核学习路径的完整性和难度合理性...',
      startedAt: new Date().toISOString(),
    });

    // 清除之前的定时器
    const timers = get().simulationTimers;
    timers.forEach(t => clearTimeout(t));

    const timer1 = setTimeout(() => {
      get().updateTaskStatus('review', 'running', 50, '检查路径完整性和能力覆盖度...');
    }, 500);

    const timer2 = setTimeout(() => {
      get().updateTaskStatus('review', 'running', 100, '路径审核通过，难度合理，覆盖所有核心能力。');
    }, 2000);

    const timer3 = setTimeout(() => {
      get().updateTask('review', {
        status: 'completed',
        progress: 100,
        summary: '路径审核通过，难度合理，覆盖所有核心能力。',
        result: '审核结果: 通过 ✓',
        completedAt: new Date().toISOString(),
      });
      set({ simulationTimers: [] });
    }, 2500);

    set({ simulationTimers: [timer1, timer2, timer3] });
  },

  cleanupTimers: () => {
    const timers = get().simulationTimers;
    timers.forEach(t => clearTimeout(t));
    set({ simulationTimers: [] });
  },

  reset: () => {
    get().cleanupTimers();
    set({
      tasks: AGENT_TASKS,
      expanded: false,
      viewMode: 'simple',
      simulationTimers: [],
    });
  },
}));
