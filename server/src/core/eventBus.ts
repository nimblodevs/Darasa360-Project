import type { DomainEvent, DomainEventName } from '../../../shared/events.ts';

export type DomainEventHandler<T = Record<string, unknown>> = (
  event: DomainEvent<T>
) => void | Promise<void>;

export class DomainEventBus {
  private readonly listeners = new Map<DomainEventName, Set<DomainEventHandler>>();

  on<T = Record<string, unknown>>(name: DomainEventName, handler: DomainEventHandler<T>): () => void {
    const existing = this.listeners.get(name) ?? new Set<DomainEventHandler>();
    existing.add(handler as DomainEventHandler);
    this.listeners.set(name, existing);
    return () => {
      existing.delete(handler as DomainEventHandler);
    };
  }

  emit<T = Record<string, unknown>>(event: DomainEvent<T>): void {
    const handlers = this.listeners.get(event.name);
    if (!handlers || handlers.size === 0) return;
    for (const handler of handlers) {
      queueMicrotask(() => {
        try {
          const result = handler(event as DomainEvent);
          if (result && typeof (result as Promise<void>).catch === 'function') {
            (result as Promise<void>).catch(() => {
              // Domain event consumers must not crash primary request flow.
            });
          }
        } catch {
          // Non-critical subscriber errors isolated from request transaction.
        }
      });
    }
  }
}
