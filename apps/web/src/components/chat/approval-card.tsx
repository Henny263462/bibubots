"use client";

import type { Approval, ApprovalAnswer } from "@bibubots/shared";
import { Ban, Check, ChevronRight, Clock, ShieldAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { RISK_LABEL } from "@/lib/labels";
import { useApproval } from "@/lib/queries";
import { cn, errorMessage, formatTime } from "@/lib/utils";
import { useApp } from "@/store/app";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { DiffView } from "./diff-view";

const riskTone = (r: Approval["risk"]) =>
  r === "read" ? ("neutral" as const) : r === "write" ? ("neutral" as const) : r === "external" ? ("warning" as const) : ("danger" as const);

export function ApprovalCardById({ approvalId }: { approvalId: string }) {
  const approval = useApproval(approvalId);
  if (!approval) return <div className="h-32 w-full max-w-lg animate-pulse rounded-2xl border border-border bg-surface" />;
  return <ApprovalCard approval={approval} />;
}

export function ApprovalCard({ approval: a, showBot }: { approval: Approval; showBot?: boolean }) {
  const upsert = useApp((s) => s.upsertApproval);
  const botName = useApp((s) => s.bots[a.botId]?.name);
  const [busy, setBusy] = useState<ApprovalAnswer | null>(null);
  const [details, setDetails] = useState(false);

  const answer = async (ans: ApprovalAnswer) => {
    setBusy(ans);
    try {
      const res = await api.call("POST /api/approvals/:id/answer", { params: { id: a.id }, body: { answer: ans } });
      upsert(res);
      if (ans === "allow_always") toast.success("Regel angelegt: wird künftig automatisch erlaubt.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const pending = a.status === "pending";
  const input = a.input === undefined ? null : typeof a.input === "string" ? a.input : JSON.stringify(a.input, null, 2);

  return (
    <div className={cn("w-full max-w-lg rounded-2xl border bg-bg p-4", pending ? "border-[color-mix(in_srgb,var(--warning)_45%,var(--border))]" : "border-border")}>
      <div className="flex items-center gap-2">
        {showBot ? <BotAvatar botId={a.botId} size={22} /> : <ShieldAlert className={cn("size-4", pending ? "text-warning" : "text-muted")} />}
        <span className="text-[13px] font-medium">{showBot && botName ? `${botName} fragt` : "Freigabe nötig"}</span>
        <Badge tone={riskTone(a.risk)}>{RISK_LABEL[a.risk]}</Badge>
        <span className="ml-auto text-[11.5px] text-muted">{formatTime(a.createdAt)}</span>
      </div>
      <p className="selectable mt-2.5 text-[14.5px] leading-snug">{a.summary}</p>
      {a.diff ? <DiffView before={a.diff.before} after={a.diff.after} className="mt-3" /> : null}
      {input ? (
        <>
          <button onClick={() => setDetails((v) => !v)} className="mt-2.5 inline-flex items-center gap-1 text-[12px] text-muted hover:text-fg">
            <ChevronRight className={cn("size-3.5 transition-transform duration-[160ms]", details && "rotate-90")} />
            Details · <span className="font-mono">{a.tool}</span>
          </button>
          <AnimatePresence initial={false}>
            {details ? (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <pre className="selectable mt-2 max-h-56 overflow-auto rounded-xl bg-surface p-3 font-mono text-[12px] whitespace-pre-wrap">{input}</pre>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </>
      ) : null}
      {pending ? (
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="sm" className="text-danger hover:bg-danger/10" loading={busy === "deny"} disabled={!!busy} onClick={() => answer("deny")}>
            Ablehnen
          </Button>
          <Button variant="outline" size="sm" loading={busy === "allow_always"} disabled={!!busy} onClick={() => answer("allow_always")}>
            Immer erlauben
          </Button>
          <Button variant="primary" size="sm" loading={busy === "allow_once"} disabled={!!busy} onClick={() => answer("allow_once")}>
            Einmal erlauben
          </Button>
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted">
          {a.status === "allowed" ? <Check className="size-3.5 text-success" /> : a.status === "denied" ? <Ban className="size-3.5 text-danger" /> : <Clock className="size-3.5" />}
          {a.status === "allowed" ? "Erlaubt" : a.status === "denied" ? "Abgelehnt" : "Abgelaufen"}
          {a.decidedAt ? ` · ${formatTime(a.decidedAt)}` : ""}
        </div>
      )}
    </div>
  );
}
