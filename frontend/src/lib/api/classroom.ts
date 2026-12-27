import { apiFetch } from "./client";

export interface SchoolClass {
  id: string;
  name: string;
  description?: string | null;
  teacher_id: string;
}

export interface ClassMember {
  id: string;
  class_id: string;
  student_id: string;
  username?: string | null;
  email?: string | null;
}

export function createClass(payload: {
  name: string;
  description?: string;
}): Promise<SchoolClass> {
  return apiFetch("/classes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listClasses(): Promise<SchoolClass[]> {
  return apiFetch("/classes");
}

export function addClassMember(
  classId: string,
  payload: { student_email?: string; student_id?: string },
): Promise<ClassMember> {
  return apiFetch(`/classes/${classId}/members`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listClassMembers(classId: string): Promise<ClassMember[]> {
  return apiFetch(`/classes/${classId}/members`);
}
