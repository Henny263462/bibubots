import { cn } from "@/lib/utils";

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

/** Round black/white monogram for a person (people have no avatar images). */
export function UserInitials({ name, size = 32, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-fg font-semibold text-bg select-none", className)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.375) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}
