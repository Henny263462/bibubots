"use client";

import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ApprovalCard } from "@/components/chat/approval-card";
import { PageFrame } from "@/components/layout/page";
import { Segmented } from "@/components/ui/segmented";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { useApp } from "@/store/app";

export default function ApprovalsPage() {
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const upsert = useApp((s) => s.upsertApproval);
  const q = useQuery({ queryKey: qk.approvals("all"), queryFn: () => api.call("GET /api/approvals", { query: { status: "all" } }), enabled: tab === "all" });
  useEffect(() => {
    q.data?.forEach((a) => {
      const cur = useApp.getState().approvals[a.id];
      if (!cur || cur.status !== a.status) upsert(a);
    });
  }, [q.data, upsert]);
  const approvals = useApp(useShallow((s) => Object.values(s.approvals)));
  const list = approvals
    .filter((a) => (tab === "pending" ? a.status === "pending" : true))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return (
    <PageFrame
      title="Freigaben"
      actions={
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "pending", label: "Offen" },
            { value: "all", label: "Verlauf" },
          ]}
        />
      }
    >
      {tab === "all" && q.isLoading ? (
        <div className="flex justify-center py-16 text-muted">
          <Spinner className="size-5" />
        </div>
      ) : list.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-20 text-center">
          <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface">
            <ShieldCheck className="size-5 text-muted" />
          </span>
          <div className="text-[15px] font-medium">{tab === "pending" ? "Alles erledigt" : "Noch keine Freigaben"}</div>
          <p className="max-w-xs text-[13px] text-muted">Wenn ein Bot etwas Wichtiges tun will, etwa eine Mail senden, fragt er hier vorher nach.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <AnimatePresence initial={false}>
            {list.map((a) => (
              <motion.div key={a.id} layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}>
                <ApprovalCard approval={a} showBot />
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </PageFrame>
  );
}
