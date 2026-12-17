"use client";

import type { CustomMcpInput, ExtensionAuth, McpTransport } from "@bibubots/shared";
import { FolderGit2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useInstall } from "./use-install";

/** Splits a command line into args; "double quotes" keep spaces. */
function splitArgs(s: string): string[] {
  return [...s.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]!);
}

function parseEnv(s: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of s.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return env;
}

const isUrl = (s: string) => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

/** "Eigener MCP-Server": remote URL or a local command in the connector container. */
export function CustomMcpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { busy, run } = useInstall();
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<McpTransport>("http");
  const [url, setUrl] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [env, setEnv] = useState("");
  const [auth, setAuth] = useState<ExtensionAuth>("none");
  const [apiKeyName, setApiKeyName] = useState("");

  const reset = () => {
    setName("");
    setTransport("http");
    setUrl("");
    setCommand("");
    setArgs("");
    setEnv("");
    setAuth("none");
    setApiKeyName("");
  };

  const valid = name.trim().length > 0 && (transport === "http" ? isUrl(url.trim()) : command.trim().length > 0);
  const effectiveAuth: ExtensionAuth = transport === "stdio" && auth === "oauth" ? "none" : auth;

  const submit = async () => {
    const custom: CustomMcpInput = {
      name: name.trim(),
      transport,
      url: transport === "http" ? url.trim() : undefined,
      command: transport === "stdio" ? command.trim() : undefined,
      args: transport === "stdio" ? splitArgs(args) : [],
      env: transport === "stdio" ? parseEnv(env) : {},
      auth: effectiveAuth,
      apiKeyName: effectiveAuth === "apiKey" && apiKeyName.trim() ? apiKeyName.trim() : undefined,
    };
    const res = await run("custom", { custom }, effectiveAuth);
    if (res) {
      reset();
      onOpenChange(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Eigener MCP-Server"
      description="Ein Server im Internet (URL) oder ein Programm, das im Verbindungs-Container läuft."
      className="max-w-xl"
      footer={
        <Button variant="primary" loading={busy === "custom"} disabled={!valid} onClick={() => void submit()}>
          Hinzufügen
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="z. B. Firmen-Wiki" />
        </Field>
        <Segmented<McpTransport>
          className="self-start"
          value={transport}
          onChange={setTransport}
          options={[
            { value: "http", label: "URL (HTTP)" },
            { value: "stdio", label: "Programm (stdio)" },
          ]}
        />
        {transport === "http" ? (
          <Field label="Server-URL">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" spellCheck={false} className="font-mono text-[13px]" />
          </Field>
        ) : (
          <>
            <Field label="Befehl" hint="Läuft im Verbindungs-Container, nicht in der Box deiner Bots.">
              <Input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" spellCheck={false} className="font-mono text-[13px]" />
            </Field>
            <Field label="Argumente" hint='Mit Leerzeichen getrennt, "in Anführungszeichen" für Leerzeichen im Argument.'>
              <Input value={args} onChange={(e) => setArgs(e.target.value)} placeholder="-y paket@1.2.3" spellCheck={false} className="font-mono text-[13px]" />
            </Field>
            <Field label="Umgebungsvariablen (optional)" hint="Eine pro Zeile, NAME=wert. Keine Geheimnisse – dafür gibt es den API-Schlüssel.">
              <Textarea value={env} onChange={(e) => setEnv(e.target.value)} spellCheck={false} className="min-h-16 font-mono text-[12.5px]" />
            </Field>
          </>
        )}
        <Field label="Anmeldung">
          <Segmented<ExtensionAuth>
            className="self-start"
            value={effectiveAuth}
            onChange={setAuth}
            options={[
              { value: "none", label: "Keine" },
              { value: "apiKey", label: "API-Schlüssel" },
              ...(transport === "http" ? [{ value: "oauth" as const, label: "OAuth" }] : []),
            ]}
          />
        </Field>
        {effectiveAuth === "apiKey" ? (
          <Field label={transport === "http" ? "Header (optional)" : "Variablenname"} hint={transport === "http" ? "Standard: Authorization mit „Bearer “." : "Name der Umgebungsvariable für den Schlüssel."}>
            <Input value={apiKeyName} onChange={(e) => setApiKeyName(e.target.value)} placeholder={transport === "http" ? "Authorization" : "API_KEY"} spellCheck={false} className="font-mono text-[13px]" />
          </Field>
        ) : null}
      </div>
    </Dialog>
  );
}

/** "Von GitHub laden": a skill, plugin or marketplace entry by URL or owner/repo/path. */
export function GithubDialog({ open, onOpenChange, kind }: { open: boolean; onOpenChange: (v: boolean) => void; kind?: "skill" }) {
  const { busy, run } = useInstall();
  const [value, setValue] = useState("");
  const valid = value.trim().length >= 3;

  const submit = async () => {
    const res = await run("github", { github: value.trim() });
    if (res) {
      setValue("");
      onOpenChange(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Von GitHub laden"
      description={kind === "skill" ? "Ein Ordner mit SKILL.md, oder ein Repo mit mehreren Skills." : "Ein Skill (SKILL.md), ein Plugin (plugin.json) oder ein Eintrag aus einem Marktplatz."}
      footer={
        <Button variant="primary" loading={busy === "github"} disabled={!valid} onClick={() => void submit()}>
          Laden
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void submit();
        }}
      >
        <Field label="Adresse" hint="z. B. anthropics/skills/skills/pdf oder https://github.com/owner/repo/tree/main/pfad">
          <div className="relative">
            <FolderGit2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="owner/repo/pfad" spellCheck={false} className="pl-9 font-mono text-[13px]" />
          </div>
        </Field>
      </form>
    </Dialog>
  );
}
