"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { SettingsSection } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

function PolicyRules() {
  const qc = useQueryClient();
  const bots = useApp((s) => s.bots);
  const q = useQuery({ queryKey: qk.policyRules, queryFn: () => api.call("GET /api/policy-rules") });
  const rules = (q.data ?? []).filter((r) => r.createdFrom !== "default");
  if (!rules.length) return <p className="text-[13px] text-muted">Noch keine eigenen Regeln. „Immer erlauben“ bei einer Freigabe legt hier eine an.</p>;
  return (
    <div className="divide-y divide-border rounded-2xl border border-border">
      {rules.map((r) => (
        <div key={r.id} className="flex items-center gap-3 px-4 py-2.5">
          <Badge tone={r.decision === "allow" ? "success" : r.decision === "deny" ? "danger" : "warning"}>
            {r.decision === "allow" ? "Erlauben" : r.decision === "deny" ? "Verbieten" : "Fragen"}
          </Badge>
          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{r.toolPattern}</span>
          <span className="truncate text-[12px] text-muted">{r.botId ? (bots[r.botId]?.name ?? "Bot") : "Alle Bots"}</span>
          <IconButton
            label="Regel löschen"
            size="sm"
            onClick={async () => {
              try {
                await api.call("DELETE /api/policy-rules/:id", { params: { id: r.id } });
                void qc.invalidateQueries({ queryKey: qk.policyRules });
              } catch (err) {
                toast.error(errorMessage(err));
              }
            }}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

/** Tab "Regeln": what bots may do without asking. */
export function RuleSettings() {
  return (
    <SettingsSection title="Eigene Regeln" description="Was Bots ohne Rückfrage dürfen.">
      <PolicyRules />
    </SettingsSection>
  );
}
