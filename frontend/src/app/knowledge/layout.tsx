import type React from "react";

import AppLayout from "@/components/common/AppLayout";

export default function KnowledgeLayout({ children }: { children: React.ReactNode }) {
  return <AppLayout>{children}</AppLayout>;
}
