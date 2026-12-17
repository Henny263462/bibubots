"use client";

import { Bell, Box, CircleUserRound, Gauge, HardDrive, KeyRound, ListChecks, Plug, Power, Settings2, Wrench } from "lucide-react";
import type { ComponentType } from "react";
import { AdminSettings } from "@/components/admin/admin-settings";
import { BoxView } from "@/components/box/box-page";
import type { SectionDef } from "@/components/ui/section-dialog";
import type { SettingsTab } from "@/store/app";
import { HarnessLogins } from "./harness-logins";
import { PasskeySettings } from "./passkeys";
import { GeneralSettings } from "./sections/general";
import { KillSwitchSettings } from "./sections/kill-switch";
import { NotificationSettings } from "./sections/notifications";
import { ProfileSettings } from "./sections/profile";
import { RuleSettings } from "./sections/rules";
import { StorageSettings } from "./storage";
import { UsageSettings } from "./usage";
import { SettingsSection } from "@/components/layout/page";

export type TabDef = SectionDef<SettingsTab> & {
  group: "app" | "bots" | "box" | "admin";
  /** Only listed for admins. */
  adminOnly?: boolean;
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
  { id: "profile", label: "Profil", icon: CircleUserRound, group: "app", keywords: "name passwort über mich beschreibung konto e-mail", Body: ProfileSettings },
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
  { id: "box", label: "Box", icon: Box, group: "box", layout: "fill", keywords: "dateien terminal desktop computer ordner hochladen", Body: BoxView },
  {
    id: "admin",
    label: "Verwaltung",
    icon: Wrench,
    group: "admin",
    adminOnly: true,
    keywords: "admin personen nutzer instanz limits firecrawl google workspace harnesses status speicher",
    Body: AdminSettings,
  },
];

export const GROUP_LABEL: Record<TabDef["group"], string | null> = { app: null, bots: "Bots", box: "Deine Box", admin: "Instanz" };

/** Old `/settings#…` anchors → tab. */
export const HASH_TAB: Record<string, SettingsTab> = {
  passkeys: "passkeys",
  nutzung: "usage",
  speicher: "storage",
  "not-aus": "kill",
  harnesses: "harnesses",
  box: "box",
  verwaltung: "admin",
};
