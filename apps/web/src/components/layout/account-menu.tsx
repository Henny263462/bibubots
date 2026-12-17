"use client";

import type { UserSettings } from "@bibubots/shared";
import { Box, ChevronsUpDown, LogOut, Monitor, Moon, Puzzle, Settings, ShieldCheck, Sun, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { CountBadge } from "@/components/ui/badge";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { applyTheme, type ThemePref } from "@/lib/theme";
import { cn, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";

export function signOut() {
  void authClient.signOut().finally(() => {
    useApp.getState().reset();
    window.location.replace("/login");
  });
}

async function setTheme(theme: ThemePref) {
  applyTheme(theme);
  const st = useApp.getState();
  const prev = st.settings;
  if (!prev) return;
  st.setSettings({ ...prev, theme } as UserSettings);
  try {
    useApp.getState().setSettings(await api.call("PATCH /api/me/settings", { body: { theme } }));
  } catch (err) {
    useApp.getState().setSettings(prev);
    toast.error(errorMessage(err));
  }
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

const THEMES: { value: ThemePref; label: string; icon: ReactNode }[] = [
  { value: "light", label: "Hell", icon: <Sun /> },
  { value: "dark", label: "Dunkel", icon: <Moon /> },
  { value: "system", label: "System", icon: <Monitor /> },
];

/** Account row at the bottom of the sidebar; opens settings, extensions, box, admin, theme and sign-out. */
export function AccountMenu() {
  const router = useRouter();
  const openSettings = useApp((s) => s.openSettings);
  const openExtensions = useApp((s) => s.openExtensions);
  const user = useApp((s) => s.user);
  const theme = useApp((s) => s.settings?.theme ?? "system");
  const pendingCount = useApp((s) => Object.values(s.approvals).filter((a) => a.status === "pending").length);
  if (!user) return null;

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          className="flex h-14 w-full items-center gap-2.5 rounded-2xl px-2.5 text-left transition-colors duration-[120ms] hover:bg-hover data-[state=open]:bg-hover"
          aria-label="Konto und Einstellungen"
        >
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-fg text-[12px] font-semibold text-bg">{initials(user.name)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] leading-tight font-medium">{user.name}</span>
            <span className="block truncate text-[11.5px] leading-tight text-muted">{user.email}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted" />
        </button>
      </DropdownTrigger>
      <DropdownContent side="top" align="start" sideOffset={8} className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[240px]">
        <DropdownItem onSelect={() => openSettings("general")}>
          <Settings /> Einstellungen
        </DropdownItem>
        <DropdownItem onSelect={() => openExtensions()}>
          <Puzzle /> Erweiterungen
        </DropdownItem>
        <DropdownItem onSelect={() => openSettings("box")}>
          <Box /> Box
        </DropdownItem>
        <DropdownItem onSelect={() => router.push("/approvals")}>
          <ShieldCheck /> <span className="flex-1">Freigaben</span>
          {pendingCount > 0 ? <CountBadge count={pendingCount} /> : null}
        </DropdownItem>
        {user.role === "admin" ? (
          <DropdownItem onSelect={() => openSettings("admin")}>
            <Wrench /> Verwaltung
          </DropdownItem>
        ) : null}
        <DropdownSeparator />
        <DropdownLabel>Design</DropdownLabel>
        <div className="flex gap-1 px-1 pb-1" role="radiogroup" aria-label="Design">
          {THEMES.map((t) => (
            <DropdownItem
              key={t.value}
              role="radio"
              aria-checked={theme === t.value}
              onSelect={(e) => {
                e.preventDefault();
                void setTheme(t.value);
              }}
              className={cn("h-8 flex-1 justify-center gap-1.5 px-1 text-[12.5px]", theme === t.value && "bg-surface-2 font-medium [&_svg]:!text-fg")}
            >
              {t.icon} {t.label}
            </DropdownItem>
          ))}
        </div>
        <DropdownSeparator />
        <DropdownItem onSelect={signOut}>
          <LogOut /> Abmelden
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}
