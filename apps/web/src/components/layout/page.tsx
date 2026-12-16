"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

export function PageFrame({ title, actions, children, className }: { title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 md:px-6">
        <IconButton label="Zurück" className="md:hidden" asChild>
          <Link href="/">
            <ArrowLeft />
          </Link>
        </IconButton>
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{title}</h1>
        {actions}
      </header>
      <div className="scroll-area min-h-0 flex-1">
        <div className={cn("mx-auto w-full max-w-[760px] px-4 py-6 md:px-6", className)}>{children}</div>
      </div>
    </div>
  );
}

export function SettingsSection({ id, title, description, children }: { id?: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="mb-10 scroll-mt-6">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {description ? <p className="mt-0.5 text-[13px] text-muted">{description}</p> : null}
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

export function Row({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-border px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium">{title}</div>
        {description ? <div className="mt-0.5 text-[12.5px] text-muted">{description}</div> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}
