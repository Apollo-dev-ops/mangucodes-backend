/**
 * Bounded Fair Queue
 *
 * Fair scheduling with backpressure. Requests are enqueued with a priority
 * and dequeued in FIFO order within the same priority band.
 */

export type QueuedRequest<T> = {
  id: string;
  priority: number;
  payload: T;
  enqueuedAt: number;
};

export class BoundedQueue<T> {
  private items: QueuedRequest<T>[] = [];
  private capacity: number;

  constructor(capacity = 100) {
    this.capacity = capacity;
  }

  enqueue(item: QueuedRequest<T>): boolean {
    if (this.items.length >= this.capacity) return false;
    this.items.push(item);
    this.items.sort((a, b) => a.priority - b.priority || a.enqueuedAt - b.enqueuedAt);
    return true;
  }

  dequeue(): QueuedRequest<T> | undefined {
    return this.items.shift();
  }

  size(): number {
    return this.items.length;
  }

  isFull(): boolean {
    return this.items.length >= this.capacity;
  }
}