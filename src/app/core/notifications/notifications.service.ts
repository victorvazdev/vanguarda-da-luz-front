import { Injectable, Injector, effect, inject, signal } from '@angular/core';
import { SessionService } from '../auth/session.service';
import type { Application } from '../data/applications';
import { FIREBASE_APP, FirestoreClient } from '../firebase/firebase.providers';
import { applicationNoticeText } from '../models/wow';
import { forgetDevice, readDevice, rememberDevice } from './device-storage';

/**
 * `unsupported`: o navegador não tem notificações (no iPhone e no iPad, só com o site na Tela
 * de Início); `blocked`: a pessoa bloqueou a permissão.
 */
export type NotificationState = 'unsupported' | 'blocked' | 'off' | 'on';

function supported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/**
 * Notificações de novas candidaturas neste navegador, para administradores.
 *
 * Com o site aberto, o próprio site acompanha as candidaturas e avisa na hora. Com o site
 * fechado, quem avisa é a tarefa do GitHub Actions (scripts/notificar-candidaturas.ts). As
 * duas usam a mesma `tag`, então o segundo aviso substitui o primeiro em vez de repetir.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly session = inject(SessionService);
  private readonly firestore = inject(FirestoreClient);
  private readonly app = inject(FIREBASE_APP);
  private readonly injector = inject(Injector);

  private readonly _state = signal<NotificationState>('off');
  readonly state = this._state.asReadonly();

  /** Acompanha a sessão: avisa enquanto um administrador com notificações ativas usa o site. */
  start(): void {
    effect(
      (onCleanup) => {
        const uid = this.session.access() === 'admin' ? this.session.user()?.uid : undefined;
        this.refresh(uid);
        if (!uid || this.state() !== 'on') return;
        let active = true;
        let stop: (() => void) | null = null;
        onCleanup(() => {
          active = false;
          stop?.();
        });
        // O identificador do navegador pode mudar: renova o registro a cada visita.
        void this.register(uid, () => active).catch(() => undefined);
        void Promise.all([this.firestore.get(), import('../data/new-applications')])
          .then(([db, m]) => {
            if (active) stop = m.watchNewApplications(db, show, () => undefined);
          })
          .catch(() => undefined);
      },
      { injector: this.injector },
    );
  }

  /** Pede a permissão e registra este navegador. Deve ser chamado a partir de um clique. */
  async enable(): Promise<boolean> {
    const uid = this.session.user()?.uid;
    if (!uid || !supported()) return false;
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') await this.register(uid, () => true);
      return permission === 'granted';
    } catch {
      return false;
    } finally {
      this.refresh(uid);
    }
  }

  async disable(): Promise<boolean> {
    const uid = this.session.user()?.uid;
    const device = readDevice();
    if (!uid || !device) return false;
    try {
      const [db, m] = await Promise.all([
        this.firestore.get(),
        import('../data/notification-devices'),
      ]);
      await m.deleteDevice(db, uid, device.id);
    } catch {
      return false;
    }
    forgetDevice();
    this.refresh(uid);
    // Sem o registro no Firestore já não há envio; isto só limpa o navegador.
    void import('./push').then((p) => p.unregisterPush(this.app)).catch(() => undefined);
    return true;
  }

  private async register(uid: string, wanted: () => boolean): Promise<void> {
    const [db, push, m] = await Promise.all([
      this.firestore.get(),
      import('./push'),
      import('../data/notification-devices'),
    ]);
    const id = await push.registerPush(this.app);
    if (!wanted()) return;
    await m.saveDevice(db, uid, id);
    if (!wanted()) return;
    const previous = readDevice();
    rememberDevice({ uid, id });
    if (previous?.uid === uid && previous.id !== id) await m.deleteDevice(db, uid, previous.id);
  }

  private refresh(uid: string | undefined): void {
    if (!supported()) this._state.set('unsupported');
    else if (Notification.permission === 'denied') this._state.set('blocked');
    else if (Notification.permission === 'granted' && uid && readDevice()?.uid === uid) {
      this._state.set('on');
    } else this._state.set('off');
  }
}

/** Aviso com o site aberto, no mesmo formato do enviado pelo GitHub Actions. */
function show(application: Application): void {
  void navigator.serviceWorker.ready
    .then((registration) =>
      registration.showNotification('Nova candidatura', {
        body: applicationNoticeText(application),
        tag: `candidatura-${application.uid}-${application.submittedAt.getTime()}`,
        icon: '/images/icone-192.png',
      }),
    )
    .catch(() => undefined);
}
