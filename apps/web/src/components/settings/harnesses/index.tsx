"use client";

import type { HarnessDef } from "@bibubots/shared";
import { useApp } from "@/store/app";
import { HarnessRow } from "./harness-row";

const NO_HARNESSES: HarnessDef[] = [];

/**
 * Harnesses of this instance (enabled by an admin) with install state, login and uninstall.
 * Each person installs ACP harnesses into their own box; claude and codex are part of the box image.
 */
export function HarnessLogins() {
  const harnesses = useApp((s) => s.instance?.harnesses) ?? NO_HARNESSES;
  const isAdmin = useApp((s) => s.user?.role === "admin");
  const enabled = harnesses.filter((h) => h.enabled);
  const hint = isAdmin ? (
    <p className="px-1 text-[12.5px] text-muted">
      Weitere Harnesses wie Gemini CLI, OpenCode, Qwen Code, Grok oder Cursor schaltest du unter{" "}
      <button onClick={() => useApp.getState().openSettings("admin")} className="underline underline-offset-2 hover:text-fg">
        Verwaltung → Instanz
      </button>{" "}
      frei. Danach lassen sie sich hier installieren.
    </p>
  ) : null;
  if (!enabled.length) {
    return (
      <>
        <p className="text-[13px] text-muted">Keine Harnesses freigeschaltet. Ein Admin kann sie in der Verwaltung aktivieren.</p>
        {hint}
      </>
    );
  }
  return (
    <>
      {enabled.map((h) => (
        <HarnessRow key={h.id} harness={h} />
      ))}
      {hint}
    </>
  );
}
