"use client";

import type { UserSettings } from "@bibubots/shared";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

/** Optimistic PATCH of the own settings; rolls back on error. */
export function usePatchSettings() {
  const setSettings = useApp((s) => s.setSettings);
  return async (patch: Partial<UserSettings>) => {
    const prev = useApp.getState().settings;
    if (prev) setSettings({ ...prev, ...patch });
    try {
      setSettings(await api.call("PATCH /api/me/settings", { body: patch }));
    } catch (err) {
      if (prev) setSettings(prev);
      toast.error(errorMessage(err));
    }
  };
}
