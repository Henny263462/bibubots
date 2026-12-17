"use client";

import type { User } from "@bibubots/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SettingsSection } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/icon-button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/store/app";
import { UserDialog } from "./user-dialog";

/** Admin: people of this instance. */
export function UsersSection() {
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
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[13px] font-semibold">{u.name.slice(0, 1).toUpperCase()}</span>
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
