"use client";

import type { HarnessInstallState, ServerEvent } from "@bibubots/shared";
import { create } from "zustand";

export interface InstallProgress {
  installId: string;
  state: HarnessInstallState;
  line?: string;
  version?: string;
  error?: string;
}

interface InstallStore {
  /** Last progress per harness id (cleared on dismiss). */
  byHarness: Record<string, InstallProgress>;
  started: (harness: string, installId: string, line: string) => void;
  clear: (harness: string) => void;
}

export const useInstalls = create<InstallStore>((set) => ({
  byHarness: {},
  started: (harness, installId, line) => set((s) => ({ byHarness: { ...s.byHarness, [harness]: { installId, state: "installing", line } } })),
  clear: (harness) =>
    set((s) => {
      const next = { ...s.byHarness };
      delete next[harness];
      return { byHarness: next };
    }),
}));

/** Fed from the realtime socket (store/realtime.ts). */
export function onHarnessInstallEvent(e: ServerEvent) {
  if (e.type !== "harness.install") return;
  useInstalls.setState((s) => {
    const prev = s.byHarness[e.harness];
    return {
      byHarness: {
        ...s.byHarness,
        [e.harness]: {
          installId: e.installId,
          state: e.state,
          // Keep the last line while only the state changes.
          line: e.line ?? (e.state === "installing" ? prev?.line : undefined),
          ...(e.version ? { version: e.version } : {}),
          ...(e.error ? { error: e.error } : {}),
        },
      },
    };
  });
}
