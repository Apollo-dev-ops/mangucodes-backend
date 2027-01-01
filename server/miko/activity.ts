/**
 * Miko activity events.
 *
 * These are safe, user-facing descriptions of real work in one chat turn. They
 * never contain private model reasoning, prompts, tool instructions or secrets.
 * Each event has an id, a description, a status, a timestamp and, once it ends,
 * a duration. The stream route sends every change to the client.
 */

export type MikoActivityStatus = "pending" | "running" | "completed" | "failed";

export type MikoActivityCategory =
  | "understand"
  | "context"
  | "file"
  | "memory"
  | "knowledge"
  | "generate"
  | "store"
  | "done";

export type MikoActivityEvent = {
  id: string;
  description: string;
  status: MikoActivityStatus;
  category: MikoActivityCategory;
  /** Epoch milliseconds when the step started. */
  at: number;
  /** Only set when the step has ended. */
  durationMs?: number;
};

type Emit = (event: MikoActivityEvent) => void;

export class MikoActivity {
  private readonly emit?: Emit;
  private readonly events = new Map<string, MikoActivityEvent>();
  private sequence = 0;

  constructor(emit?: Emit) {
    this.emit = emit;
  }

  /** Add a step in the pending state. */
  add(description: string, category: MikoActivityCategory = "context"): string {
    this.sequence += 1;
    const id = `step-${this.sequence}`;
    const event: MikoActivityEvent = {
      id,
      description,
      status: "pending",
      category,
      at: Date.now(),
    };
    this.events.set(id, event);
    this.emit?.(event);
    return id;
  }

  start(id: string, description?: string): void {
    const event = this.events.get(id);
    if (!event) {
      if (!description) return;
      const newId = this.add(description);
      this.start(newId);
      return;
    }
    if (description) event.description = description;
    event.status = "running";
    event.at = Date.now();
    delete event.durationMs;
    this.emit?.({ ...event });
  }

  finish(id: string, status: "completed" | "failed" = "completed"): void {
    const event = this.events.get(id);
    if (!event) return;
    event.status = status;
    event.durationMs = Math.max(0, Date.now() - event.at);
    this.emit?.({ ...event });
  }

  /** Mark every step that has not ended, so the panel never hangs. */
  settle(status: "completed" | "failed" = "completed"): void {
    for (const event of this.events.values()) {
      if (event.status === "running" || event.status === "pending") this.finish(event.id, status);
    }
  }

  /** Descriptions of the steps that really ran, oldest first. */
  snapshot(): string[] {
    return Array.from(this.events.values())
      .filter((event) => event.status !== "pending")
      .map((event) => event.description);
  }

  /** Every event, oldest first. */
  list(): MikoActivityEvent[] {
    return Array.from(this.events.values()).map((event) => ({ ...event }));
  }

  latest(): MikoActivityEvent | null {
    const all = this.list();
    return all.length > 0 ? all[all.length - 1] : null;
  }
}
