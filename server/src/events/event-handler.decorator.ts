import { SetMetadata } from '@nestjs/common';
import type { DomainEventName } from './event-envelope.ts';

export const EVENT_HANDLER_KEY = 'darasa:event_handler';
export const OnDomainEvent = (eventName: DomainEventName) =>
  SetMetadata(EVENT_HANDLER_KEY, eventName);
