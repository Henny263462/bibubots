"use client";

import type { InstanceSettings } from "@bibubots/shared";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Row, SettingsSection } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { copyText } from "@/lib/utils";

type Draft = InstanceSettings;
type CardProps = { draft: Draft; setDraft: (d: Draft) => void };
/** Write-only secret: what the person typed (empty = keep the stored one) and whether one is stored. */
type SecretProps = { value: string; onChange: (v: string) => void; stored: boolean };

type Limits = InstanceSettings["limits"];
const LIMIT_FIELDS: { key: keyof Limits; label: string; hint: string }[] = [
  { key: "maxBotsPerUser", label: "Bots pro Person", hint: "Höchstzahl" },
  { key: "maxTasksPerUser", label: "Gleichzeitige Aufträge", hint: "pro Person" },
  { key: "maxScreensPerUser", label: "Bildschirme pro Person", hint: "inkl. Zusatzbildschirme" },
  { key: "taskBudgetSeconds", label: "Laufzeit pro Auftrag", hint: "Sekunden" },
  { key: "groupBotMessagesPerMinute", label: "Bot-Nachrichten pro Minute", hint: "pro Gruppe" },
  { key: "groupMaxConsecutiveBotMessages", label: "Bot-Nachrichten am Stück", hint: "ohne Menschen" },
  { key: "boxDiskQuotaGb", label: "Speicher pro Box (GB)", hint: "Warnung ab 90 %, 0 = keins" },
];

export function BoxModeCard({ draft, setDraft }: CardProps) {
  return (
    <SettingsSection title="Boxen" description="Wo die Bots arbeiten.">
      <Row title="Box-Modus" description={draft.boxMode === "per_user" ? "Eine Box pro Person (empfohlen)." : "Jeder Bot bekommt eine eigene Box."}>
        <Segmented
          value={draft.boxMode}
          onChange={(boxMode) => setDraft({ ...draft, boxMode })}
          options={[
            { value: "per_user", label: "Pro Person" },
            { value: "per_bot", label: "Pro Bot" },
          ]}
        />
      </Row>
    </SettingsSection>
  );
}

export function LimitsCard({ draft, setDraft }: CardProps) {
  const setLimit = (k: keyof Limits, v: string) => setDraft({ ...draft, limits: { ...draft.limits, [k]: Math.max(0, Number.parseInt(v || "0", 10) || 0) } });
  return (
    <SettingsSection title="Limits">
      <div className="grid gap-3 sm:grid-cols-2">
        {LIMIT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} hint={f.hint}>
            <Input type="number" min={0} value={draft.limits[f.key]} onChange={(e) => setLimit(f.key, e.target.value)} />
          </Field>
        ))}
      </div>
    </SettingsSection>
  );
}

function SecretInput({ label, secret }: { label: string; secret: SecretProps }) {
  return (
    <Field label={label} hint={secret.stored ? "Ein Wert ist gespeichert. Neuer Wert ersetzt ihn." : "Wird verschlüsselt gespeichert und nie angezeigt."}>
      <Input type="password" value={secret.value} placeholder={secret.stored ? "••••••••••••" : ""} autoComplete="off" onChange={(e) => secret.onChange(e.target.value)} />
    </Field>
  );
}

export function FirecrawlCard({ draft, setDraft, apiKey }: CardProps & { apiKey: SecretProps }) {
  const fc = draft.firecrawl;
  return (
    <SettingsSection title="Websuche (Firecrawl)">
      <Row title="Modus">
        <Segmented
          value={fc.mode}
          onChange={(mode) => setDraft({ ...draft, firecrawl: { ...fc, mode } })}
          options={[
            { value: "self_hosted", label: "Selbst gehostet" },
            { value: "cloud", label: "Cloud" },
            { value: "off", label: "Aus" },
          ]}
        />
      </Row>
      {fc.mode !== "off" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="URL" hint={fc.mode === "cloud" ? "Leer lassen für api.firecrawl.dev" : "z. B. http://firecrawl:3002"}>
            <Input value={fc.url} onChange={(e) => setDraft({ ...draft, firecrawl: { ...fc, url: e.target.value } })} />
          </Field>
          <SecretInput label="API-Key" secret={apiKey} />
        </div>
      ) : null}
    </SettingsSection>
  );
}

/** OAuth client for the Google Workspace extensions (Gmail, Kalender, Drive …). */
export function GoogleCard({ draft, setDraft, clientSecret }: CardProps & { clientSecret: SecretProps }) {
  const google = draft.google ?? { clientId: "", clientSecret: "" };
  const redirect = typeof window === "undefined" ? "" : `${window.location.origin}/api/extensions/oauth/callback`;
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void copyText(redirect).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  return (
    <SettingsSection
      title="Google Workspace"
      description="Damit Bots Gmail, Kalender und Drive nutzen können. In der Google Cloud Console einen OAuth-Client vom Typ „Webanwendung“ anlegen und „Use this client for an AI-powered agent“ aktivieren."
    >
      <Field label="Weiterleitungs-URI" hint="Bei „Autorisierte Weiterleitungs-URIs“ eintragen.">
        <div className="flex items-center gap-1.5">
          <div className="selectable flex h-10 min-w-0 flex-1 items-center truncate rounded-xl bg-surface px-3 font-mono text-[12.5px]">{redirect}</div>
          <IconButton label={copied ? "Kopiert" : "Kopieren"} variant="outline" onClick={copy}>
            {copied ? <Check /> : <Copy />}
          </IconButton>
        </div>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Client-ID">
          <Input value={google.clientId} autoComplete="off" placeholder="…apps.googleusercontent.com" onChange={(e) => setDraft({ ...draft, google: { ...google, clientId: e.target.value.trim() } })} />
        </Field>
        <SecretInput label="Client-Secret" secret={clientSecret} />
      </div>
    </SettingsSection>
  );
}

export function HarnessesCard({ draft, setDraft }: CardProps) {
  return (
    <SettingsSection title="Harnesses" description="Welche Agent-Programme Personen nutzen dürfen.">
      <Row title="Standard-Harness" description="Für neue Bots und Bot-Entwürfe.">
        <Select
          className="w-44"
          value={draft.defaultHarness}
          onValueChange={(defaultHarness) => setDraft({ ...draft, defaultHarness })}
          options={draft.harnesses.filter((h) => h.enabled).map((h) => ({ value: h.id, label: h.label }))}
        />
      </Row>
      <div className="divide-y divide-border rounded-2xl border border-border">
        {draft.harnesses.map((h, i) => (
          <div key={h.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-medium">{h.label}</span>
                <Badge>{h.kind === "acp" ? "ACP" : h.kind === "claude" ? "Agent SDK" : "App Server"}</Badge>
              </div>
              {h.command?.length ? <div className="truncate font-mono text-[12px] text-muted">{h.command.join(" ")}</div> : null}
            </div>
            <Switch
              checked={h.enabled}
              onCheckedChange={(enabled) => {
                const harnesses = draft.harnesses.slice();
                harnesses[i] = { ...h, enabled };
                setDraft({ ...draft, harnesses });
              }}
            />
          </div>
        ))}
      </div>
    </SettingsSection>
  );
}
