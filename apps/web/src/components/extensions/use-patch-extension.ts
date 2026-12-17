"use client";

import type { Extension, RouteBody } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { putExtension } from "./ext-queries";

type Patch = RouteBody<"PATCH /api/extensions/:id">;

/** Optimistic PATCH of an installed server; reverts and toasts on error. */
export function usePatchExtension() {
  const qc = useQueryClient();
  return async (ext: Extension, patch: Patch, optimistic: Partial<Extension> = {}) => {
    putExtension(qc, { ...ext, ...optimistic });
    try {
      putExtension(qc, await api.call("PATCH /api/extensions/:id", { params: { id: ext.id }, body: patch }));
    } catch (err) {
      putExtension(qc, ext);
      toast.error(errorMessage(err));
    }
  };
}
