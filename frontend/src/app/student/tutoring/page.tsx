import { redirect } from "next/navigation";

/** 错题辅导已并入智能辅导的「错题诊断」技能，旧入口统一重定向。 */
export default function StudentTutoringPage() {
  redirect("/knowledge");
}
