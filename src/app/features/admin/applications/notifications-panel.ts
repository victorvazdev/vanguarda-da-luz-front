import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NotificationsService } from '../../../core/notifications/notifications.service';

/** Ativa ou desativa, neste navegador, as notificações de novas candidaturas. */
@Component({
  selector: 'app-notifications-panel',
  template: `
    <section class="notice panel" aria-labelledby="titulo-notificacoes">
      <div class="panel__text">
        <h2 id="titulo-notificacoes" class="panel__title">Notificações neste navegador</h2>
        <p class="muted" aria-live="polite">
          @switch (state()) {
            @case ('on') {
              Ativadas. Você recebe um aviso quando alguém se candidata, mesmo com o site fechado
              (nesse caso, com alguns minutos de atraso). Ao sair da conta, elas são desativadas.
            }
            @case ('off') {
              Desativadas. Ative para receber um aviso quando alguém se candidatar, mesmo com o site
              fechado.
            }
            @case ('blocked') {
              Bloqueadas. Libere as notificações deste site nas configurações do navegador e
              recarregue a página.
            }
            @case ('unsupported') {
              Este navegador não oferece notificações. No iPhone e no iPad, adicione o site à Tela
              de Início e abra-o por lá.
            }
          }
        </p>
        @if (error(); as message) {
          <p class="panel__error" role="alert">{{ message }}</p>
        }
      </div>
      @if (state() === 'on') {
        <button type="button" class="btn btn--outline" [disabled]="busy()" (click)="disable()">
          Desativar notificações
        </button>
      } @else if (state() === 'off') {
        <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="enable()">
          Ativar notificações
        </button>
      }
    </section>
  `,
  styles: `
    .panel {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-4);
      margin-bottom: var(--space-5);
    }

    .panel__text {
      flex: 1 1 20rem;
    }

    .panel__title {
      margin-bottom: var(--space-1);
      font-family: var(--font-body);
      font-size: 1.0625rem;
      font-weight: 700;
    }

    .panel__error {
      margin-top: var(--space-2);
      color: var(--color-error);
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsPanel {
  private readonly notifications = inject(NotificationsService);

  protected readonly state = this.notifications.state;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async enable(): Promise<void> {
    const ok = await this.run(() => this.notifications.enable());
    // Com a permissão bloqueada, o próprio texto do painel explica o que fazer.
    if (!ok && this.state() === 'off') {
      this.error.set('As notificações não foram ativadas. Permita no navegador e tente novamente.');
    }
  }

  protected async disable(): Promise<void> {
    const ok = await this.run(() => this.notifications.disable());
    if (!ok) this.error.set('Não foi possível desativar as notificações. Tente novamente.');
  }

  private async run(action: () => Promise<boolean>): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    try {
      return await action();
    } finally {
      this.busy.set(false);
    }
  }
}
