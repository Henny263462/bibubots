"use client";

import type { ReactNode } from "react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/** Toolbar row at the top of a panel tab: controls left, primary action right. */
export function TabToolbar({ children, action, className }: { children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-10 items-center gap-2 px-4 pt-3 pb-2", className)}>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {action}
    </div>
  );
}

/** Muted one-line description used in toolbars. */
export function ToolbarHint({ children }: { children: ReactNode }) {
  return <span className="truncate text-[13px] text-muted">{children}</span>;
}

/** Sentence-case sub heading inside a tab. */
export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-h-8 items-center justify-between gap-2", className)}>
      <h3 className="text-[13px] font-semibold text-fg">{children}</h3>
      {action}
    </div>
  );
}

export function LoadingState() {
  return (
    <div className="flex justify-center py-16 text-muted">
      <Spinner className="size-5" />
    </div>
  );
}

/** Icon + one sentence + optional primary action. */
export function EmptyState({ icon, text, action }: { icon: ReactNode; text: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-8 py-14 text-center">
      <span className="inline-flex size-11 items-center justify-center rounded-2xl bg-surface-2 text-muted [&_svg]:size-5">{icon}</span>
      <p className="max-w-[260px] text-[13px] leading-relaxed text-muted">{text}</p>
      {action}
    </div>
  );
}

/** Clean list row: leading visual, title, subtitle, trailing controls. */
export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  className,
}: {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      {leading ? <span className="flex shrink-0 items-center">{leading}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium">{title}</span>
        {subtitle ? <span className="block truncate text-[12px] text-muted">{subtitle}</span> : null}
      </span>
    </>
  );
  return (
    <div className={cn("group/row flex items-center gap-1 rounded-xl transition-colors duration-[120ms] hover:bg-hover", className)}>
      {onClick ? (
        <button onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-left">
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5">{body}</div>
      )}
      {trailing ? <div className="flex shrink-0 items-center gap-0.5 pr-2">{trailing}</div> : null}
    </div>
  );
}

/** Trailing actions that only show on hover (always visible on touch). */
export function HoverActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-[120ms] group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-100">
      {children}
    </div>
  );
}

/** Leading icon tile for list rows. */
export function RowIcon({ children }: { children: ReactNode }) {
  return <span className="inline-flex size-8 items-center justify-center rounded-xl bg-surface-2 text-muted [&_svg]:size-4">{children}</span>;
}
