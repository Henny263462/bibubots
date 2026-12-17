"use client";

import { Bell, Gauge, HardDrive, KeyRound, ListChecks, Plug, Power, Settings2, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { SettingsTab } from "@/store/app";
import { HarnessLogins } from "./harness-logins";
import { PasskeySettings } from "./passkeys";
import { GeneralSettings } from "./sections/general";
import { KillSwitchSettings } from "./sections/kill-switch";
import { NotificationSettings } from "./sections/notifications";
import { RuleSettings } from "./sections/rules";
import { StorageSettings } from "./storage";
import { UsageSettings } from "./usage";
import { SettingsSection } from "@/components/layout/page";

export type TabDef = {
  id: SettingsTab;
  label: string;
  icon: LucideIcon;
  group: "app" | "bots";
  /** Extra words the search matches. */
  keywords: string;
  Body: ComponentType;
};

const section = (title: string, description: string, Inner: ComponentType) =>
  function Section() {
    return (
      <SettingsSection title={title} description={description}>
        <Inner />
      </SettingsSection>
    );
  };

export const TABS: TabDef[] = [
  { id: "general", label: "Allgemein", icon: Settings2, group: "app", keywords: "konto abmelden design hell dunkel theme chat werkzeug schritte desktop autostart server", Body: GeneralSettings },
  { id: "notifications", label: "Benachrichtigungen", icon: Bell, group: "app", keywords: "push mitteilungen freigaben aufträge nachrichten", Body: NotificationSettings },
  {
    id: "passkeys",
    label: "Passkeys",
    icon: KeyRound,
    group: "app",
    keywords: "anmelden login passwort fingerabdruck face sicherheit",
    Body: section("Passkeys", "Anmelden ohne Passwort, mit Fingerabdruck, Gesicht oder Geräte-PIN.", PasskeySettings),
  },
  {
    id: "harnesses",
    label: "Harnesses",
    icon: Plug,
    group: "bots",
    keywords: "claude codex gemini opencode qwen grok cursor anmelden installieren abo modelle",
    Body: section("Harnesses", "Jede Person meldet sich mit ihrem eigenen Abo an. Zugangsdaten verlassen deine Box nicht.", HarnessLogins),
  },
  {
    id: "usage",
    label: "Nutzung",
    icon: Gauge,
    group: "bots",
    keywords: "usage limits abo tokens kosten verbrauch",
    Body: section("Nutzung", "Abo-Limits und Tokens deiner Bots.", UsageSettings),
  },
  {
    id: "storage",
    label: "Speicher",
    icon: HardDrive,
    group: "bots",
    keywords: "box platz dateien aufräumen cache",
    Body: section("Speicher", "Was in deiner Box Platz belegt, und was weg kann.", StorageSettings),
  },
  { id: "rules", label: "Regeln", icon: ListChecks, group: "bots", keywords: "erlauben verbieten fragen freigaben werkzeuge", Body: RuleSettings },
  { id: "kill", label: "Not-Aus", icon: Power, group: "bots", keywords: "stopp anhalten notfall", Body: KillSwitchSettings },
];

export const GROUP_LABEL: Record<TabDef["group"], string | null> = { app: null, bots: "Bots" };

/** Old `/settings#…` anchors → tab. */
export const HASH_TAB: Record<string, SettingsTab> = {
  passkeys: "passkeys",
  nutzung: "usage",
  speicher: "storage",
  "not-aus": "kill",
  harnesses: "harnesses",
};
