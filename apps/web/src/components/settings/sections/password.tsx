"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { SettingsSection } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/utils";

const MIN = 10;

/** Set or change the own password (passkeys stay as they are). */
export function PasswordSection() {
  const q = useQuery({ queryKey: ["me", "password"], queryFn: () => api.call("GET /api/me/password") });
  const hasPassword = q.data ? q.data.set : q.isError ? true : null;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [saving, setSaving] = useState(false);

  const mismatch = repeat.length > 0 && next !== repeat;
  const tooShort = next.length > 0 && next.length < MIN;
  const canSave = next.length >= MIN && next === repeat && (!hasPassword || current.length > 0);

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await api.call("POST /api/me/password", { body: { current: hasPassword ? current : undefined, next } });
      toast.success(hasPassword ? "Passwort geändert" : "Passwort gesetzt");
      void q.refetch();
      setCurrent("");
      setNext("");
      setRepeat("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (hasPassword === null) return null;

  return (
    <SettingsSection
      title="Passwort"
      description={hasPassword ? "Andere Geräte bleiben angemeldet." : "Du meldest dich bisher ohne Passwort an. Hier kannst du eins setzen."}
    >
      <form
        className="space-y-3 rounded-2xl border border-border p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {hasPassword ? (
          <Field label="Aktuelles Passwort" htmlFor="pw-current">
            <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Neues Passwort" htmlFor="pw-next" hint={tooShort ? `Mindestens ${MIN} Zeichen.` : undefined}>
            <Input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Wiederholen" htmlFor="pw-repeat" hint={mismatch ? "Stimmt nicht überein." : undefined}>
            <Input id="pw-repeat" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="sm" disabled={!canSave} loading={saving}>
            {hasPassword ? "Passwort ändern" : "Passwort setzen"}
          </Button>
        </div>
      </form>
    </SettingsSection>
  );
}
