import { redirect } from "next/navigation";

export default function TeacherQuestionsPage() {
  redirect("/teacher/exam?tab=paper");
}
