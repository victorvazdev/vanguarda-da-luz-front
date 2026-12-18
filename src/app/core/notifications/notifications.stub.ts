import { signal } from '@angular/core';
import { NotificationsService, type NotificationState } from './notifications.service';

/** Substituto do NotificationsService para testes, sem navegador nem Firebase. */
export function provideNotificationsStub(initial: NotificationState = 'off') {
  const state = signal<NotificationState>(initial);
  const stub = {
    state,
    /** Situação após `enable()`. */
    afterEnable: 'on' as NotificationState,
    disableOk: true,
    start: () => undefined,
    enable: () => {
      state.set(stub.afterEnable);
      return Promise.resolve(stub.afterEnable === 'on');
    },
    disable: () => {
      if (stub.disableOk) state.set('off');
      return Promise.resolve(stub.disableOk);
    },
  };
  return { stub, provider: { provide: NotificationsService, useValue: stub } };
}
