"use client";

import type { ExtensionAuth, InstallInput, InstallResult } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/utils";
import { openOAuthPopup, startConnect } from "./connect";
import { install, installSummary, needsAccount } from "./ext-queries";
import { openDetail } from "./ext-store";

/**
 * Install something and, if a server needs an account, continue straight into connecting it
 * (detail view + OAuth popup / API key / login form).
 */
export function useInstall() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (busyKey: string, input: InstallInput, auth?: ExtensionAuth | null): Promise<InstallResult | null> => {
    // The popup must open inside the click (before any await), or the browser blocks it.
    const popup = auth === "oauth" ? openOAuthPopup() : null;
    setBusy(busyKey);
    try {
      const res = await install(qc, input);
      toast.success(installSummary(res));
      const next = res.extensions.find(needsAccount);
      if (next) {
        openDetail(next.id);
        await startConnect(qc, next, { popup });
      } else popup?.close();
      return res;
    } catch (err) {
      popup?.close();
      toast.error(errorMessage(err));
      return null;
    } finally {
      setBusy(null);
    }
  };

  return { busy, run };
}
