"use client";

import { SectionDialog } from "@/components/ui/section-dialog";
import { useLast } from "@/lib/use-last";
import { useApp } from "@/store/app";
import { GROUP_LABEL, TABS } from "./tabs";

/** App settings as a large dialog: section list with search on the left, the open section on the right. */
export function SettingsDialog() {
  const tab = useApp((s) => s.settingsTab);
  const openSettings = useApp((s) => s.openSettings);
  const user = useApp((s) => s.user);
  const tabs = TABS.filter((t) => !t.adminOnly || user?.role === "admin");
  const shown = useLast(tab);
  const current = tabs.find((t) => t.id === shown) ?? tabs[0]!;

  return (
    <SectionDialog
      open={tab !== null}
      onClose={() => openSettings(null)}
      title="Einstellungen"
      sections={tabs}
      groupLabels={GROUP_LABEL}
      current={current.id}
      onSelect={openSettings}
      layoutId="settings-tab"
      searchLabel="Einstellungen durchsuchen"
      navFooter={
        user ? (
          <div className="flex items-center gap-2.5 px-4 py-3">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fg text-[12px] font-semibold text-bg">{user.name.slice(0, 1).toUpperCase()}</span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] leading-tight font-medium">{user.name}</span>
              <span className="block truncate text-[11.5px] leading-tight text-muted">{user.email}</span>
            </span>
          </div>
        ) : null
      }
    >
      <current.Body />
    </SectionDialog>
  );
}
