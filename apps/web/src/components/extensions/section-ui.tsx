"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Heading of a block inside an Extensions section. */
export function SectionHead({ title, hint, action, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex items-end justify-between gap-3", className)}>
      <div className="min-w-0">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        {hint ? <p className="mt-0.5 text-[12.5px] text-muted">{hint}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-1.5">{action}</div> : null}
    </div>
  );
}

/** Bordered group of rows. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-border overflow-hidden rounded-2xl border border-border", className)}>{children}</div>;
}
