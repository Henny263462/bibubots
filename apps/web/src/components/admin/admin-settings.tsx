"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApp } from "@/store/app";
import { InstanceSection } from "./instance-section";
import { StatusSection } from "./status-section";
import { AdminStorageTab } from "./storage-tab";
import { UsersSection } from "./users-section";

/** "Verwaltung" section of the settings dialog (admins only). */
export function AdminSettings() {
  const user = useApp((s) => s.user);
  if (user?.role !== "admin") return <p className="py-16 text-center text-[13px] text-muted">Nur für Admins.</p>;
  return (
    <Tabs defaultValue="users">
      <TabsList className="mb-6">
        <TabsTrigger value="users">Personen</TabsTrigger>
        <TabsTrigger value="instance">Instanz</TabsTrigger>
        <TabsTrigger value="status">Status</TabsTrigger>
        <TabsTrigger value="storage">Speicher</TabsTrigger>
      </TabsList>
      <TabsContent value="users">
        <UsersSection />
      </TabsContent>
      <TabsContent value="instance">
        <InstanceSection />
      </TabsContent>
      <TabsContent value="status">
        <StatusSection />
      </TabsContent>
      <TabsContent value="storage">
        <AdminStorageTab />
      </TabsContent>
    </Tabs>
  );
}
