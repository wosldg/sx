/**
 * 智能辅导本地学习记录（纯 localStorage，无跨模块联动）
 * 辅导页在 练习通过/总结节点/错题收录/引导答错 时写入，供实时学情悬浮卡展示。
 * 存储：localStorage，key = tutor_sync_v1_<userId>（userKey 为空时回退到旧键 tutor_sync_v1）
 * 说明：按用户隔离，同一浏览器切换账号时学习记录不互相串用。
 */

/** 单次辅导会话记录 */
export interface TutorSessionRecord {
  id: string;
  title: string;
  date: number; // 会话结束时间戳
  durationMin: number; // 学习时长（分钟）
  kps: string[]; // 知识点覆盖
  errorCount: number; // 错题数量
}

/** 薄弱知识点 */
export interface TutorWeakKp {
  name: string;
  count: number; // 出错次数
}

export interface TutorSyncData {
  completedKps: string[]; // 辅导中完成的知识点
  weakKps: TutorWeakKp[]; // 薄弱知识点
  sessions: TutorSessionRecord[]; // 辅导会话记录
}

const LEGACY_KEY = "tutor_sync_v1";

/** 存储键：按用户 ID 隔离；未提供用户 ID 时使用旧键 */
const storageKey = (userKey?: string): string => {
  const k = (userKey || "").trim();
  return k ? `${LEGACY_KEY}_${k}` : LEGACY_KEY;
};

const empty = (): TutorSyncData => ({ completedKps: [], weakKps: [], sessions: [] });

/** 读取联动数据（容错：损坏/不存在时返回空结构） */
export const getTutorSync = (userKey?: string): TutorSyncData => {
  try {
    const raw = localStorage.getItem(storageKey(userKey));
    if (!raw) return empty();
    const d = JSON.parse(raw);
    return {
      completedKps: Array.isArray(d.completedKps) ? d.completedKps : [],
      weakKps: Array.isArray(d.weakKps) ? d.weakKps : [],
      sessions: Array.isArray(d.sessions) ? d.sessions : [],
    };
  } catch {
    return empty();
  }
};

const save = (d: TutorSyncData, userKey?: string) => {
  try {
    localStorage.setItem(storageKey(userKey), JSON.stringify(d));
  } catch {
    /* 存储满时忽略 */
  }
};

/** 标记知识点完成（去重） */
export const addCompletedKp = (name: string, userKey?: string) => {
  const t = name?.trim();
  if (!t) return;
  const d = getTutorSync(userKey);
  if (!d.completedKps.includes(t)) d.completedKps.push(t);
  save(d, userKey);
};

/** 记录薄弱知识点（同一知识点累加出错次数） */
export const addWeakKp = (name: string, userKey?: string) => {
  const t = name?.trim();
  if (!t) return;
  const d = getTutorSync(userKey);
  const hit = d.weakKps.find((w) => w.name === t);
  if (hit) hit.count += 1;
  else d.weakKps.push({ name: t, count: 1 });
  save(d, userKey);
};

/** 记录一次辅导会话（最新在前，最多保留 20 条） */
export const recordTutorSession = (rec: TutorSessionRecord, userKey?: string) => {
  const d = getTutorSync(userKey);
  d.sessions = [rec, ...d.sessions].slice(0, 20);
  save(d, userKey);
};

/** 辅导会话总学习时长（分钟） */
export const tutorTotalMinutes = (userKey?: string): number =>
  Math.round(getTutorSync(userKey).sessions.reduce((s, r) => s + (r.durationMin || 0), 0));
