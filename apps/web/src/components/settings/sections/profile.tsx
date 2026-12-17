"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SettingsSection } from "@/components/layout/page";
import { UserInitials } from "@/components/layout/user-initials";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { PasswordSection } from "./password";

const ABOUT_MAX = 2000;

function NameForm() {
  const user = useApp((s) => s.user);
  const [name, setName] = useState(user?.name ?? "");
  const [saving, setSaving] = useState(false);
  if (!user) return null;
  const changed = name.trim() !== user.name && name.trim().length > 0;

  const save = async () => {
    if (!changed) return;
    setSaving(true);
    try {
      useApp.getState().setUser(await api.call("PATCH /api/me", { body: { name: name.trim() } }));
      toast.success("Name gespeichert");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-start gap-4 rounded-2xl border border-border p-4">
      <UserInitials name={name.trim() || user.name} size={52} />
      <div className="min-w-0 flex-1 space-y-3">
        <Field label="Name" htmlFor="profile-name">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Input id="profile-name" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} />
            {changed ? (
              <Button type="submit" variant="primary" loading={saving} className="shrink-0">
                Speichern
              </Button>
            ) : null}
          </form>
        </Field>
        <Field label="E-Mail" hint={user.role === "admin" ? "Admin dieser Instanz" : "Die E-Mail ändert ein Admin."}>
          <Input value={user.email} readOnly disabled />
        </Field>
      </div>
    </div>
  );
}

function AboutForm() {
  const saved = useApp((s) => s.settings?.about ?? "");
  const [about, setAbout] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const changed = about.trim() !== saved.trim();

  const save = async () => {
    setSaving(true);
    try {
      useApp.getState().setSettings(await api.call("PATCH /api/me/settings", { body: { about: about.trim() } }));
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2">
      <Textarea
        value={about}
        maxLength={ABOUT_MAX}
        rows={6}
        placeholder={"Zum Beispiel: Ich bin Vertriebsleiter bei …, den ganzen Tag in Calls. Antworte kurz. Termine nie vor 9 Uhr. Meine Assistentin heißt …"}
        onChange={(e) => setAbout(e.target.value)}
        className="min-h-36"
      />
      <div className="flex items-center gap-3">
        <span className="flex-1 text-xs text-muted tabular-nums">
          {about.length} / {ABOUT_MAX}
        </span>
        {done ? (
          <span className="inline-flex items-center gap-1 text-[12.5px] text-muted">
            <Check className="size-3.5" /> Gespeichert
          </span>
        ) : null}
        <Button variant="primary" size="sm" disabled={!changed} loading={saving} onClick={() => void save()}>
          Speichern
        </Button>
      </div>
    </div>
  );
}

/** Tab "Profil": name, a description the bots read, password. */
export function ProfileSettings() {
  const ready = useApp((s) => !!s.user && !!s.settings);
  if (!ready) return null;
  return (
    <>
      <SettingsSection title="Profil" description="So sehen dich die anderen und deine Bots.">
        <NameForm />
      </SettingsSection>
      <SettingsSection title="Über mich" description="Was deine Bots über dich wissen sollen: Rolle, Firma, Gewohnheiten, wie sie schreiben sollen. Sie lesen das bei jeder Antwort mit.">
        <AboutForm />
      </SettingsSection>
      <PasswordSection />
    </>
  );
}
