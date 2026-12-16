"use client";

import { Check, Info, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

/** Undo state is shared across views (chat and worklog) for the same token. */
const undone = new Set<string>();

export function useUndo(token?: string) {
  const [state, setState] = useState<"idle" | "busy" | "done">(token && undone.has(token) ? "done" : "idle");
  const undo = async () => {
    if (!token) return;
    setState("busy");
    try {
      await api.call("POST /api/undo/:token", { params: { token } });
      undone.add(token);
      setState("done");
    } catch (err) {
      setState("idle");
      toast.error(errorMessage(err));
    }
  };
  return { state, undo };
}

export function UndoButton({ token }: { token: string }) {
  const { state, undo } = useUndo(token);
  return state === "done" ? (
    <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-fg">
      <Check className="size-3.5" /> Rückgängig gemacht
    </span>
  ) : (
    <button
      type="button"
      onClick={undo}
      disabled={state === "busy"}
      className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-border px-2 text-[12px] font-medium text-fg transition-colors duration-[120ms] hover:bg-hover"
    >
      {state === "busy" ? <Spinner className="size-3" /> : <Undo2 className="size-3" />} Rückgängig
    </button>
  );
}

export function NoticePart({ text, undoToken }: { kind: string; text: string; undoToken?: string }) {
  return (
    <div className="flex max-w-full items-center gap-2 text-[12.5px] text-muted">
      <Info className="size-3.5 shrink-0" />
      <span className="selectable min-w-0">{text}</span>
      {undoToken ? <UndoButton token={undoToken} /> : null}
    </div>
  );
}
