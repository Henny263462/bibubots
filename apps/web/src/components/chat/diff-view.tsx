import { cn } from "@/lib/utils";

type Line = { kind: "same" | "add" | "del"; text: string };

/** Minimal line diff (LCS), good enough for instruction changes. */
export function diffLines(before: string, after: string): Line[] {
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length * b.length > 250_000) {
    return [...a.map((t) => ({ kind: "del" as const, text: t })), ...b.map((t) => ({ kind: "add" as const, text: t }))];
  }
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const out: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ kind: "same", text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ kind: "del", text: a[i++]! });
    else out.push({ kind: "add", text: b[j++]! });
  }
  while (i < a.length) out.push({ kind: "del", text: a[i++]! });
  while (j < b.length) out.push({ kind: "add", text: b[j++]! });
  return out;
}

export function DiffView({ before, after, className }: { before: string; after: string; className?: string }) {
  const lines = diffLines(before, after);
  return (
    <div className={cn("selectable max-h-72 overflow-auto rounded-xl border border-border bg-surface py-2 font-mono text-[12px] leading-relaxed", className)}>
      {lines.map((l, i) => (
        <div
          key={i}
          className={cn(
            "flex gap-2 px-3 whitespace-pre-wrap",
            l.kind === "add" && "bg-success/10",
            l.kind === "del" && "bg-danger/10 text-muted line-through decoration-danger/40",
          )}
        >
          <span className={cn("w-3 shrink-0 select-none", l.kind === "add" ? "text-success" : l.kind === "del" ? "text-danger" : "text-muted/50")}>
            {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
          </span>
          <span className="min-w-0 flex-1">{l.text || " "}</span>
        </div>
      ))}
    </div>
  );
}
