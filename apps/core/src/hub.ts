import type { ServerEvent } from "@bibubots/shared";

/** One open client socket (web, desktop, mobile). */
export interface ClientConn {
  id: string;
  userId: string;
  send(data: string): void;
  close(): void;
  /** Conversation the client currently shows (for push suppression and read state). */
  focus: string | null;
}

/** Per-user fan-out of realtime events. Never sends one user's data to another user. */
export class Hub {
  private byUser = new Map<string, Set<ClientConn>>();
  /** Test hook / observers: every event published. */
  private listeners = new Set<(userId: string, event: ServerEvent) => void>();

  add(conn: ClientConn) {
    let set = this.byUser.get(conn.userId);
    if (!set) {
      set = new Set();
      this.byUser.set(conn.userId, set);
    }
    set.add(conn);
  }

  remove(conn: ClientConn) {
    const set = this.byUser.get(conn.userId);
    if (!set) return;
    set.delete(conn);
    if (set.size === 0) this.byUser.delete(conn.userId);
  }

  publish(userId: string, event: ServerEvent) {
    for (const l of this.listeners) l(userId, event);
    const set = this.byUser.get(userId);
    if (!set) return;
    const data = JSON.stringify(event);
    for (const conn of set) {
      try {
        conn.send(data);
      } catch {
        // socket closed concurrently; cleanup happens in onClose
      }
    }
  }

  onPublish(fn: (userId: string, event: ServerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  isOnline(userId: string): boolean {
    return (this.byUser.get(userId)?.size ?? 0) > 0;
  }

  /** True if any of the user's clients currently shows this conversation. */
  isFocused(userId: string, conversationId: string): boolean {
    const set = this.byUser.get(userId);
    if (!set) return false;
    for (const c of set) if (c.focus === conversationId) return true;
    return false;
  }

  disconnectUser(userId: string) {
    const set = this.byUser.get(userId);
    if (!set) return;
    for (const c of [...set]) c.close();
    this.byUser.delete(userId);
  }

  connectionCount(): number {
    let n = 0;
    for (const s of this.byUser.values()) n += s.size;
    return n;
  }
}
