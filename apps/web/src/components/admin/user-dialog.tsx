"use client";

import type { User } from "@bibubots/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage } from "@/lib/utils";

/** Add a person, or edit name, role and password of one. */
export function UserDialog({ open, onOpenChange, user }: { open: boolean; onOpenChange: (v: boolean) => void; user: User | null }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "user">("user");
  const [busy, setBusy] = useState(false);

  // Fill the form whenever the dialog opens (or switches to another person).
  const [shown, setShown] = useState<{ open: boolean; user: User | null }>({ open: false, user: null });
  if (shown.open !== open || shown.user !== user) {
    setShown({ open, user });
    if (open) {
      setEmail(user?.email ?? "");
      setName(user?.name ?? "");
      setPassword("");
      setRole(user?.role ?? "user");
    }
  }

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
