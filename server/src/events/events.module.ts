import { DynamicModule, Global, Module } from '@nestjs/common';
import { DomainEventBus } from './domain-event-bus.ts';
import { EVENT_BUS } from './events.tokens.ts';

@Global()
@Module({})
export class EventsModule {
  static forRoot(bus = new DomainEventBus()): DynamicModule {
    return {
      module: EventsModule,
      providers: [{ provide: EVENT_BUS, useValue: bus }],
      exports: [EVENT_BUS],
    };
  }
}
