import {
  DestroyRef,
  Injectable,
  Injector,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { filter, firstValueFrom, map } from 'rxjs';
import { FIREBASE_AUTH, FirestoreClient } from '../firebase/firebase.providers';
import { forgetDevice, readDevice } from '../notifications/device-storage';
import { PATHS } from '../routing/paths';
import { resolveAccess, type ResolvedAccess, type UserAccount } from './access';
import { ACCOUNT_MESSAGES } from './messages';

/** Estado da sessão: usuário do Firebase Auth + documento `users/{uid}`, em signals. */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly auth = inject(FIREBASE_AUTH);
  private readonly firestore = inject(FirestoreClient);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);

  private readonly _user = signal<User | null | undefined>(undefined);
  private readonly _account = signal<UserAccount | null | undefined>(undefined);
  private readonly _notice = signal<string | null>(null);

  readonly user = this._user.asReadonly();
  readonly account = this._account.asReadonly();
  readonly access = computed(() => resolveAccess(this._user(), this._account()));
  readonly isAuthenticated = computed(() => !!this._user());
  /** Aviso a exibir na tela de login (ex.: conta desativada durante o uso). */
  readonly notice = this._notice.asReadonly();

  private readonly access$ = toObservable(this.access, { injector: this.injector });

  constructor() {
    let unsubscribeAccount: (() => void) | null = null;
    let generation = 0;
    let syncedEmail: string | null = null;
    let adoptedBattleTag: string | null = null;

    const unsubscribeAuth = onAuthStateChanged(this.auth, async (user) => {
      const current = ++generation;
      unsubscribeAccount?.();
      unsubscribeAccount = null;
      this._user.set(user);

      if (!user) {
        this._account.set(null);
        return;
      }

      this._account.set(undefined);
      const [db, { doc, onSnapshot }] = await Promise.all([
        this.firestore.get(),
        import('firebase/firestore'),
      ]);
      if (current !== generation) return; // o usuário mudou enquanto carregava

      unsubscribeAccount = onSnapshot(
        doc(db, 'users', user.uid),
        (snap) => {
          const account = snap.exists() ? (snap.data() as UserAccount) : null;
          this._account.set(account);
          // E-mail trocado e confirmado no Firebase Auth: a conta passa a usar o novo endereço.
          // Uma tentativa por endereço (uma escrita recusada não deve se repetir em laço).
          const email = user.email;
          if (
            account &&
            email &&
            account.email !== email &&
            (account.status === 'pendente' || account.status === 'ativo') &&
            syncedEmail !== `${user.uid}:${email}`
          ) {
            syncedEmail = `${user.uid}:${email}`;
            void import('./account-settings')
              .then((m) => m.syncAccountEmail(db, user.uid, email))
              .catch(() => undefined);
          }
          // BattleTag de candidatura antiga: passa para a conta (uma tentativa por sessão).
          if (
            account &&
            !account.battleTag &&
            (account.status === 'pendente' || account.status === 'ativo') &&
            adoptedBattleTag !== user.uid
          ) {
            adoptedBattleTag = user.uid;
            void import('./account-settings')
              .then((m) => m.adoptApplicationBattleTag(db, user.uid))
              .catch(() => undefined);
          }
        },
        () => this._account.set(null),
      );
    });

    // Conta desativada (no login ou durante o uso): encerra a sessão e leva ao login.
    effect(() => {
      if (this.access() !== 'blocked') return;
      untracked(() => void this.endBlockedSession());
    });

    inject(DestroyRef).onDestroy(() => {
      unsubscribeAuth();
      unsubscribeAccount?.();
    });
  }

  /**
   * Resolve com o perfil assim que ele estiver definido e sincronizado com o
   * Firebase Auth (logo após um login, o listener do Auth ainda pode estar atrasado).
   */
  resolvedAccess(): Promise<ResolvedAccess> {
    const ready = (): ResolvedAccess | null => {
      const access = this.access();
      const synced = (this._user()?.uid ?? null) === (this.auth.currentUser?.uid ?? null);
      return access !== 'loading' && synced ? access : null;
    };
    const now = ready();
    if (now) return Promise.resolve(now);
    return firstValueFrom(
      this.access$.pipe(
        map(() => ready()),
        filter((a): a is ResolvedAccess => a !== null),
      ),
    );
  }

  clearNotice(): void {
    this._notice.set(null);
  }

  async signOut(): Promise<void> {
    await this.releaseDevice();
    return signOut(this.auth);
  }

  /** Quem sai da conta deixa de receber notificações neste navegador. */
  private async releaseDevice(): Promise<void> {
    const uid = this.auth.currentUser?.uid;
    const device = readDevice();
    if (!uid || device?.uid !== uid) return;
    forgetDevice();
    // Sem conexão, a remoção não pode impedir a pessoa de sair.
    const remove = Promise.all([this.firestore.get(), import('../data/notification-devices')])
      .then(([db, m]) => m.deleteDevice(db, uid, device.id))
      .catch(() => undefined);
    await Promise.race([remove, new Promise((done) => setTimeout(done, 3000))]);
  }

  private async endBlockedSession(): Promise<void> {
    this._notice.set(ACCOUNT_MESSAGES.disabled);
    await this.signOut();
    await this.router.navigateByUrl(PATHS.signIn);
  }
}
