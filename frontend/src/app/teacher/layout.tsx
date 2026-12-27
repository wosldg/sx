import type React from "react";

import AppLayout from "@/components/common/AppLayout";

export default function TeacherLayout({ children }: { children: React.ReactNode }) {
  return <AppLayout>{children}</AppLayout>;
}
