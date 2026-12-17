"use client";

import type { ExtensionSuggestion } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Lightbulb } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { BotAvatar } from "@/components/bots/bot-avatar";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/panels/panel-ui";
import { api } from "@/lib/api";
import { errorMessage, formatRelative } from "@/lib/utils";
import { useApp } from "@/store/app";
import { KindBadge } from "./ext-icon";
import { extKeys, useCurated, useInstalled, useSuggestions } from "./ext-queries";
import { openDetail, openExtensions, useExtUi } from "./ext-store";
import { useInstall } from "./use-install";

export const openSuggestions = (list: ExtensionSuggestion[] | undefined) => (list ?? []).filter((s) => s.status === "open");

export function SuggestionsSection() {
  const q = useSuggestions();
  const list = openSuggestions(q.data);
  if (q.isLoading) return <LoadingState />;
  if (!list.length) {
    return <EmptyState icon={<Lightbulb />} text="Keine offenen Vorschläge. Wenn einem Bot ein Zugang oder ein Skill fehlt, schlägt er ihn hier vor." />;
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">Deine Bots installieren nichts selbst. Du entscheidest, was sie bekommen.</p>
      <AnimatePresence initial={false}>
        {list.map((s) => (
          <motion.div
            key={s.id}
            layout
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, height: 0, marginTop: 0, transition: { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] } }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden"
          >
            <SuggestionCard s={s} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function SuggestionCard({ s }: { s: ExtensionSuggestion }) {
  const qc = useQueryClient();
  const botName = useApp((st) => st.bots[s.botId]?.name ?? "Ein Bot");
  const curated = useCurated();
  const installed = useInstalled();
  const { busy, run } = useInstall();
  const [dismissing, setDismissing] = useState(false);
  const entry = curated.data?.find((e) => e.id === s.catalogId);
  const ext = installed.data?.extensions.find((e) => e.catalogId === s.catalogId);

  const dismiss = async () => {
    setDismissing(true);
    try {
      await api.call("POST /api/extensions/suggestions/:id/dismiss", { params: { id: s.id } });
      qc.setQueryData<ExtensionSuggestion[]>(extKeys.suggestions, (old) => old?.filter((x) => x.id !== s.id));
    } catch (err) {
      toast.error(errorMessage(err));
      setDismissing(false);
    }
  };

  const view = () => {
    useExtUi.setState({ discoverQuery: s.name });
    openExtensions("discover");
  };

  return (
    <div className="rounded-2xl border border-border bg-bg p-4">
      <div className="flex items-center gap-2.5">
        <BotAvatar botId={s.botId} size={28} animate={false} />
        <span className="min-w-0 flex-1 truncate text-[13px]">
          <span className="font-medium">{botName}</span> <span className="text-muted">schlägt vor</span>
        </span>
        <span className="shrink-0 text-[11.5px] text-muted">{formatRelative(s.createdAt)}</span>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="truncate text-[15px] font-semibold">{s.name}</span>
        <KindBadge kind={s.kind} />
      </div>
      <p className="selectable mt-1 text-[13.5px] leading-snug text-muted">{s.reason}</p>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" loading={dismissing} onClick={() => void dismiss()}>
          Ablehnen
        </Button>
        <Button size="sm" variant="outline" onClick={view}>
          Ansehen
        </Button>
        {ext ? (
          <Button size="sm" variant="primary" onClick={() => openDetail(ext.id)}>
            <Check className="size-3.5" /> Installiert · Öffnen
          </Button>
        ) : (
          <Button size="sm" variant="primary" loading={busy === s.id} onClick={() => void run(s.id, { catalogId: s.catalogId }, entry?.mcp?.auth)}>
            Installieren
          </Button>
        )}
      </div>
    </div>
  );
}
