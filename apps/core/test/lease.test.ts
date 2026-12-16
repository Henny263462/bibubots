import { describe, expect, it } from "vitest";
import * as lease from "../src/services/lease.js";

const task = (id: string) => ({ kind: "task" as const, id, reason: "Formular ausfüllen" });
const session = { kind: "session" as const, id: "cnv_1", reason: "Login prüfen" };

describe("screen lease state machine", () => {
  it("grants a free screen and refreshes for the same holder", () => {
    let s = lease.emptyLease(0);
    const r = lease.request(s, task("tsk_a"), 1000);
    expect(r.result).toBe("granted");
    s = r.state;
    expect(s.holder).toMatchObject({ kind: "task", id: "tsk_a" });
    expect(lease.request(s, task("tsk_a"), 2000).result).toBe("granted");
  });

  it("busy screen → conflict, 30 s without decision → queue", () => {
    let s = lease.request(lease.emptyLease(0), task("tsk_a"), 0).state;
    const r = lease.request(s, task("tsk_b"), 1000);
    expect(r.result).toBe("conflict");
    expect(r.events[0]).toMatchObject({ type: "conflict", requester: { id: "tsk_b" }, holder: { id: "tsk_a" } });
    s = r.state;
    s = lease.activity(s, 20_000);
    let t = lease.tick(s, 20_000);
    expect(t.state.conflicts).toHaveLength(1);
    t = lease.tick(s, 31_000);
    expect(t.state.conflicts).toHaveLength(0);
    expect(t.state.queue.map((q) => q.id)).toEqual(["tsk_b"]);
    expect(t.events).toContainEqual(expect.objectContaining({ type: "queued", fromConflict: true }));
  });

  it("release hands the screen to the next in line", () => {
    let s = lease.request(lease.emptyLease(0), task("tsk_a"), 0).state;
    s = lease.request(s, task("tsk_b"), 0).state;
    s = lease.enqueue(s, "tsk_b", 1).state;
    const r = lease.release(s, "tsk_a", 5);
    expect(r.state.holder).toMatchObject({ kind: "task", id: "tsk_b" });
    expect(r.events).toContainEqual(expect.objectContaining({ type: "granted", to: expect.objectContaining({ id: "tsk_b" }) }));
  });

  it("120 s holder inactivity → automatic release", () => {
    let s = lease.request(lease.emptyLease(0), task("tsk_a"), 0).state;
    s = lease.enqueue(lease.request(s, task("tsk_b"), 1).state, "tsk_b", 1).state;
    expect(lease.tick(s, 119_000).state.holder.id).toBe("tsk_a");
    const r = lease.tick(s, 121_000);
    expect(r.events).toContainEqual(expect.objectContaining({ type: "released", auto: true }));
    expect(r.state.holder.id).toBe("tsk_b");
  });

  it("assign pauses the current holder (front of queue)", () => {
    let s = lease.request(lease.emptyLease(0), session, 0).state;
    s = lease.request(s, task("tsk_b"), 1).state;
    const r = lease.assign(s, "tsk_b", 2);
    expect(r.ok).toBe(true);
    expect(r.state.holder.id).toBe("tsk_b");
    expect(r.state.queue[0]?.id).toBe("cnv_1");
    expect(lease.assign(r.state, "tsk_zzz", 3).ok).toBe(false);
  });

  it("human takeover always wins and gives the screen back to the previous holder", () => {
    let s = lease.request(lease.emptyLease(0), task("tsk_a"), 0).state;
    s = lease.request(s, task("tsk_b"), 0).state;
    s = lease.enqueue(s, "tsk_b", 0).state;
    const t = lease.takeover(s, "usr_1", 10);
    expect(t.state.holder).toMatchObject({ kind: "human", id: "usr_1" });
    expect(t.state.paused?.id).toBe("tsk_a");
    // while human holds: requests queue
    const q = lease.request(t.state, task("tsk_c"), 11);
    expect(q.result).toBe("queued");
    // human idle short of 30 min keeps it
    expect(lease.tick(q.state, 60_000).state.holder.kind).toBe("human");
    const back = lease.humanRelease(q.state, 20);
    expect(back.state.holder.id).toBe("tsk_a");
    expect(back.state.queue.map((x) => x.id)).toEqual(["tsk_b", "tsk_c"]);
  });

  it("removing a participant cleans queue and conflicts", () => {
    let s = lease.request(lease.emptyLease(0), task("tsk_a"), 0).state;
    s = lease.request(s, task("tsk_b"), 0).state;
    s = lease.removeParticipant(s, "tsk_b", 1).state;
    expect(s.conflicts).toHaveLength(0);
    s = lease.removeParticipant(s, "tsk_a", 2).state;
    expect(s.holder.kind).toBe("none");
  });
});
