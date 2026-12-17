"use client";

import type { InstanceSettings, User } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Pencil, Plus, Power, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminStorageTab } from "@/components/admin/storage-tab";
import { PageFrame, Row, SettingsSection } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage, formatRelative } from "@/lib/utils";
import { useApp } from "@/store/app";

// ---------- Users ----------

function UserDialog({ open, onOpenChange, user }: { open: boolean; onOpenChange: (v: boolean) => void; user: User | null }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "user">("user");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail(user?.email ?? "");
    setName(user?.name ?? "");
    setPassword("");
    setRole(user?.role ?? "user");
  }, [open, user]);

  const save = async () => {
    setBusy(true);
    try {
      if (user) {
        await api.call("PATCH /api/admin/users/:id", { params: { id: user.id }, body: { name, role, ...(password ? { password } : {}) } });
      } else {
        await api.call("POST /api/admin/users", { body: { email, name, password, role } });
      }
      void qc.invalidateQueries({ queryKey: qk.adminUsers });
      onOpenChange(false);
      toast.success(user ? "Gespeichert" : `${name} wurde angelegt.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const valid = name.trim() && (user ? !password || password.length >= 10 : /\S+@\S+/.test(email) && password.length >= 10);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={user ? "Person bearbeiten" : "Person hinzufügen"}
      description={user ? user.email : "Die Person meldet sich mit E-Mail und Passwort an."}
      footer={
        <Button variant="primary" loading={busy} disabled={!valid} onClick={save}>
          {user ? "Speichern" : "Anlegen"}
        </Button>
      }
    >
      <div className="space-y-4">
        {!user ? (
          <Field label="E-Mail">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </Field>
        ) : null}
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={user ? "Neues Passwort" : "Passwort"} hint="Mindestens 10 Zeichen.">
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder={user ? "Leer lassen, um es zu behalten" : ""} />
        </Field>
        <Field label="Rolle">
          <Segmented
            value={role}
            onChange={setRole}
            options={[
              { value: "user", label: "Person" },
              { value: "admin", label: "Admin" },
            ]}
          />
        </Field>
      </div>
    </Dialog>
  );
}

function UsersTab() {
  const qc = useQueryClient();
  const me = useApp((s) => s.user);
  const q = useQuery({ queryKey: qk.adminUsers, queryFn: () => api.call("GET /api/admin/users") });
  const [editing, setEditing] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<User | null>(null);

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.call("DELETE /api/admin/users/:id", { params: { id: deleting.id } });
      void qc.invalidateQueries({ queryKey: qk.adminUsers });
      setDeleting(null);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <SettingsSection title="Personen" description="Jede Person hat eigene Bots, eigene Box und eigene Harness-Logins. Admins sehen keine fremden Chats.">
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          <Plus className="size-3.5" /> Person hinzufügen
        </Button>
      </div>
      {q.isLoading ? (
        <div className="flex justify-center py-10 text-muted">
          <Spinner className="size-5" />
        </div>
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {(q.data ?? []).map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-4 py-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold">
                {u.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{u.name}</span>
                  {u.role === "admin" ? <Badge>Admin</Badge> : null}
                  {u.id === me?.id ? <Badge tone="solid">Du</Badge> : null}
                </div>
                <div className="truncate text-[12.5px] text-muted">{u.email}</div>
              </div>
              <IconButton
                label="Bearbeiten"
                size="sm"
                onClick={() => {
                  setEditing(u);
                  setOpen(true);
                }}
              >
                <Pencil />
              </IconButton>
              {u.id !== me?.id ? (
                <IconButton label="Löschen" size="sm" className="hover:text-danger" onClick={() => setDeleting(u)}>
                  <Trash2 />
                </IconButton>
              ) : null}
            </div>
          ))}
        </div>
      )}
      <UserDialog open={open} onOpenChange={setOpen} user={editing} />
      <Confirm
        open={!!deleting}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`${deleting?.name ?? ""} löschen?`}
        description="Alle Bots, Chats und die Box dieser Person werden entfernt."
        confirmLabel="Löschen"
        danger
        onConfirm={remove}
      />
    </SettingsSection>
  );
}

// ---------- Instance ----------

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

function InstanceTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.adminSettings, queryFn: () => api.call("GET /api/admin/settings") });
  const [draft, setDraft] = useState<InstanceSettings | null>(null);
  const [newKey, setNewKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmKill, setConfirmKill] = useState(false);

  useEffect(() => {
    if (q.data) setDraft(q.data);
  }, [q.data]);

  if (!draft || !q.data) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }

  const changed = JSON.stringify(draft) !== JSON.stringify(q.data) || newKey.length > 0;
  const keySet = q.data.firecrawl.apiKey === "set" || (q.data.firecrawl.apiKey.length > 0 && q.data.firecrawl.apiKey !== "");

  const save = async (override?: Partial<InstanceSettings>) => {
    setBusy(true);
    try {
      const body: Partial<InstanceSettings> = override ?? {
        boxMode: draft.boxMode,
        limits: draft.limits,
        firecrawl: { ...draft.firecrawl, apiKey: newKey ? newKey : q.data.firecrawl.apiKey },
        harnesses: draft.harnesses,
        defaultHarness: draft.defaultHarness,
      };
      const res = await api.call("PATCH /api/admin/settings", { body });
      qc.setQueryData(qk.adminSettings, res);
      setDraft(res);
      setNewKey("");
      toast.success("Gespeichert");
      setConfirmKill(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const setLimit = (k: keyof Limits, v: string) => setDraft({ ...draft, limits: { ...draft.limits, [k]: Math.max(0, Number.parseInt(v || "0", 10) || 0) } });

  return (
    <div className="pb-20">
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

      <SettingsSection title="Limits">
        <div className="grid gap-3 sm:grid-cols-2">
          {LIMIT_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              <Input type="number" min={0} value={draft.limits[f.key]} onChange={(e) => setLimit(f.key, e.target.value)} />
            </Field>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection title="Websuche (Firecrawl)">
        <Row title="Modus">
          <Segmented
            value={draft.firecrawl.mode}
            onChange={(mode) => setDraft({ ...draft, firecrawl: { ...draft.firecrawl, mode } })}
            options={[
              { value: "self_hosted", label: "Selbst gehostet" },
              { value: "cloud", label: "Cloud" },
              { value: "off", label: "Aus" },
            ]}
          />
        </Row>
        {draft.firecrawl.mode !== "off" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="URL" hint={draft.firecrawl.mode === "cloud" ? "Leer lassen für api.firecrawl.dev" : "z. B. http://firecrawl:3002"}>
              <Input value={draft.firecrawl.url} onChange={(e) => setDraft({ ...draft, firecrawl: { ...draft.firecrawl, url: e.target.value } })} />
            </Field>
            <Field label="API-Key" hint={keySet ? "Ein Key ist gespeichert. Neuer Wert ersetzt ihn." : "Wird verschlüsselt gespeichert und nie angezeigt."}>
              <Input type="password" value={newKey} placeholder={keySet ? "••••••••••••" : ""} autoComplete="off" onChange={(e) => setNewKey(e.target.value)} />
            </Field>
          </div>
        ) : null}
      </SettingsSection>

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

      <SettingsSection title="Instanz-Not-Aus" description="Stoppt alle Runden und Aufträge aller Personen.">
        <Row title={draft.killSwitch ? "Not-Aus ist aktiv" : "Not-Aus"} description={draft.killSwitch ? "Kein Bot dieser Instanz arbeitet." : "Für Notfälle."}>
          {draft.killSwitch ? (
            <Button size="sm" variant="outline" loading={busy} onClick={() => save({ killSwitch: false })}>
              Aufheben
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={() => setConfirmKill(true)}>
              <Power className="size-3.5" /> Alles stoppen
            </Button>
          )}
        </Row>
      </SettingsSection>

      {changed ? (
        <div className="sticky bottom-4 flex justify-end">
          <div className="flex items-center gap-2 rounded-full border border-border bg-bg p-1.5 pl-4 shadow-pop">
            <span className="text-[12.5px] text-muted">Ungespeicherte Änderungen</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft(q.data!);
                setNewKey("");
              }}
            >
              Verwerfen
            </Button>
            <Button size="sm" variant="primary" loading={busy} onClick={() => save()}>
              Speichern
            </Button>
          </div>
        </div>
      ) : null}

      <Confirm
        open={confirmKill}
        onOpenChange={setConfirmKill}
        title="Instanz-Not-Aus auslösen?"
        description="Alle Bots aller Personen werden sofort angehalten."
        confirmLabel="Alles stoppen"
        danger
        loading={busy}
        onConfirm={() => save({ killSwitch: true })}
      />
    </div>
  );
}

// ---------- Status ----------

function StatusTab() {
  const q = useQuery({ queryKey: qk.adminStatus, queryFn: () => api.call("GET /api/admin/status"), refetchInterval: 10_000 });
  if (q.isLoading) {
    return (
      <div className="flex justify-center py-16 text-muted">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (!q.data) return <p className="text-[13px] text-muted">Status nicht verfügbar.</p>;
  const tone = (s: string) => (s === "online" ? "success" : s === "starting" ? "warning" : s === "error" ? "danger" : "neutral") as "success" | "warning" | "danger" | "neutral";
  const label: Record<string, string> = { online: "Online", starting: "Startet", offline: "Offline", error: "Fehler" };
  return (
    <SettingsSection title="Status">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border p-4">
          <div className="text-[12px] text-muted">Version</div>
          <div className="mt-1 font-mono text-[15px]">{q.data.version}</div>
        </div>
        <div className="rounded-2xl border border-border p-4">
          <div className="text-[12px] text-muted">Boxen online</div>
          <div className="mt-1 text-[20px] font-semibold tabular-nums">
            {q.data.boxes.filter((b) => b.status === "online").length}
            <span className="text-[13px] font-normal text-muted"> / {q.data.boxes.length}</span>
          </div>
        </div>
        <div className="rounded-2xl border border-border p-4">
          <div className="text-[12px] text-muted">Laufende Aufträge</div>
          <div className="mt-1 text-[20px] font-semibold tabular-nums">{q.data.runningTasks}</div>
        </div>
      </div>
      <div className="flex items-center justify-between pt-2">
        <span className="text-[13px] font-medium">Boxen</span>
        <IconButton label="Aktualisieren" size="sm" onClick={() => q.refetch()}>
          <RotateCw className={q.isFetching ? "spin" : ""} />
        </IconButton>
      </div>
      {q.data.boxes.length === 0 ? (
        <p className="text-[13px] text-muted">Noch keine Boxen.</p>
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {q.data.boxes.map((b) => (
            <div key={`${b.userId}-${b.botId ?? "user"}`} className="flex items-center gap-3 px-4 py-3">
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2">
                <Box className="size-4 text-muted" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{b.userName}</span>
                  {b.botId ? <Badge>eigene Box</Badge> : null}
                </div>
                <div className="text-[12px] text-muted">
                  {b.screens} Bildschirme · {b.runningTasks} Aufträge · {b.lastSeenAt ? `zuletzt ${formatRelative(b.lastSeenAt)}` : "nie gesehen"}
                </div>
              </div>
              <Badge tone={tone(b.status)}>{label[b.status] ?? b.status}</Badge>
            </div>
          ))}
        </div>
      )}
    </SettingsSection>
  );
}

export default function AdminPage() {
  const user = useApp((s) => s.user);
  if (user?.role !== "admin") {
    return (
      <PageFrame title="Verwaltung">
        <p className="py-16 text-center text-[13px] text-muted">Nur für Admins.</p>
      </PageFrame>
    );
  }
  return (
    <PageFrame title="Verwaltung">
      <Tabs defaultValue="users">
        <TabsList className="mb-6">
          <TabsTrigger value="users">Personen</TabsTrigger>
          <TabsTrigger value="instance">Instanz</TabsTrigger>
          <TabsTrigger value="status">Status</TabsTrigger>
          <TabsTrigger value="storage">Speicher</TabsTrigger>
        </TabsList>
        <TabsContent value="users">
          <UsersTab />
        </TabsContent>
        <TabsContent value="instance">
          <InstanceTab />
        </TabsContent>
        <TabsContent value="status">
          <StatusTab />
        </TabsContent>
        <TabsContent value="storage">
          <AdminStorageTab />
        </TabsContent>
      </Tabs>
    </PageFrame>
  );
}
