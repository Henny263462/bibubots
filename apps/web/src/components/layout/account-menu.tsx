"use client";

import type { UserSettings } from "@bibubots/shared";
import { Box, ChevronRight, ChevronsUpDown, LogOut, Monitor, Moon, Puzzle, Settings, ShieldCheck, Sun, Wrench, type LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CountBadge } from "@/components/ui/badge";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/menu";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { applyTheme, type ThemePref } from "@/lib/theme";
import { cn, errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { UserInitials } from "./user-initials";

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

const THEMES: { value: ThemePref; label: string; Icon: LucideIcon }[] = [
  { value: "light", label: "Hell", Icon: Sun },
  { value: "dark", label: "Dunkel", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/** Icon-only theme switch with a sliding knob; lives inside the menu without closing it. */
function ThemeSwitch({ value }: { value: ThemePref }) {
  return (
    <div role="radiogroup" aria-label="Design" className="flex rounded-full bg-surface-2 p-0.5">
      {THEMES.map(({ value: v, label, Icon }) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => void setTheme(v)}
            className={cn(
              "relative inline-flex size-7 items-center justify-center rounded-full transition-colors duration-[120ms] outline-none focus-visible:ring-2 focus-visible:ring-fg/30",
              active ? "text-fg" : "text-muted hover:text-fg",
            )}
          >
            {active ? (
              <motion.span
                layoutId="account-theme-knob"
                transition={{ type: "spring", stiffness: 620, damping: 44 }}
                className="absolute inset-0 rounded-full bg-bg shadow-[0_1px_2px_rgba(0,0,0,0.12)]"
              />
            ) : null}
            <Icon className="relative size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

/** Account row at the bottom of the sidebar; opens profile, settings, extensions, box, admin, theme and sign-out. */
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
          <UserInitials name={user.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] leading-tight font-medium">{user.name}</span>
            <span className="block truncate text-[11.5px] leading-tight text-muted">{user.email}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted" />
        </button>
      </DropdownTrigger>
      <DropdownContent side="top" align="start" sideOffset={8} className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[248px] p-1.5">
        <DropdownItem onSelect={() => openSettings("profile")} className="group h-auto gap-3 rounded-xl px-2 py-2">
          <UserInitials name={user.name} size={36} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] leading-tight font-semibold text-fg">{user.name}</span>
            <span className="mt-0.5 block truncate text-[12px] leading-tight text-muted">Profil bearbeiten</span>
          </span>
          <ChevronRight className="opacity-0 transition-opacity duration-[120ms] group-data-[highlighted]:opacity-100" />
        </DropdownItem>
        <DropdownSeparator />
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
        <div className="flex h-9 items-center gap-2 pr-1 pl-2.5 text-[13.5px]">
          <span className="flex-1 text-muted">Design</span>
          <ThemeSwitch value={theme} />
        </div>
        <DropdownSeparator />
        <DropdownItem onSelect={signOut}>
          <LogOut /> Abmelden
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}
