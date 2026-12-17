"use client";

import type { Extension } from "@bibubots/shared";
import { create } from "zustand";
import { useApp } from "@/store/app";
import type { ExtensionsTab } from "./extensions-dialog";

/** Open state of the Extensions dialog (app store: `extensionsTab` / `openExtensions`). */
export const useExtensionsTab = () => useApp((s) => s.extensionsTab);
export const openExtensions = (tab: ExtensionsTab | null) => useApp.getState().openExtensions(tab);

/** UI state shared by the sections: open detail view, pending account connections. */
interface ExtUi {
  /** Installed MCP server shown in detail (Installiert). */
  detailId: string | null;
  /** Prefill for the Entdecken search (e.g. from a suggestion). */
  discoverQuery: string;
  /** Asks for an API key before connecting. */
  apiKeyFor: Extension | null;
  /** Interactive login in progress. */
  login: { loginId: string; extension: Extension } | null;
  /** OAuth popup was blocked: offer a link instead. */
  blockedRedirect: { url: string; extension: Extension } | null;
  /** OAuth popup open for this extension. */
  oauthPending: string | null;
}

export const useExtUi = create<ExtUi>(() => ({
  detailId: null,
  discoverQuery: "",
  apiKeyFor: null,
  login: null,
  blockedRedirect: null,
  oauthPending: null,
}));

export const showDetail = (id: string | null) => useExtUi.setState({ detailId: id });

/** Jump to an installed server's detail view. */
export function openDetail(id: string) {
  useExtUi.setState({ detailId: id });
  openExtensions("installed");
}
