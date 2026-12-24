"use client";

import { Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { SubPageHeader } from "@/components/sub-page-header";

export function ToolsPageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <SubPageHeader
      workspaceHeader
      title={title}
      icon={<Wrench aria-hidden="true" className="h-5 w-5 text-[var(--primary)]" />}
      rightSlot={children}
    />
  );
}
