import { TestBed } from '@angular/core/testing';
import type { NotificationState } from '../../../core/notifications/notifications.service';
import { provideNotificationsStub } from '../../../core/notifications/notifications.stub';
import { NotificationsPanel } from './notifications-panel';

async function setup(initial: NotificationState) {
  const { stub, provider } = provideNotificationsStub(initial);
  TestBed.configureTestingModule({ imports: [NotificationsPanel], providers: [provider] });
  const fixture = TestBed.createComponent(NotificationsPanel);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return {
    stub,
    text: () => el.textContent?.replace(/\s+/g, ' ') ?? '',
    button: () => el.querySelector('button'),
    alert: () => el.querySelector('[role=alert]')?.textContent ?? null,
    click: async () => {
      el.querySelector('button')!.click();
      await fixture.whenStable();
    },
  };
}

describe('NotificationsPanel', () => {
  it('ativa e desativa as notificações', async () => {
    const p = await setup('off');
    expect(p.button()?.textContent).toContain('Ativar notificações');
    await p.click();
    expect(p.text()).toContain('Ativadas.');
    expect(p.button()?.textContent).toContain('Desativar notificações');
    await p.click();
    expect(p.text()).toContain('Desativadas.');
    expect(p.alert()).toBeNull();
  });

  it('avisa quando a ativação não foi concluída', async () => {
    const p = await setup('off');
    p.stub.afterEnable = 'off';
    await p.click();
    expect(p.alert()).toContain('não foram ativadas');
  });

  it('avisa quando não foi possível desativar', async () => {
    const p = await setup('on');
    p.stub.disableOk = false;
    await p.click();
    expect(p.alert()).toContain('Não foi possível desativar');
    expect(p.button()?.textContent).toContain('Desativar');
  });

  it('explica o bloqueio, sem botão', async () => {
    const p = await setup('off');
    p.stub.afterEnable = 'blocked';
    await p.click();
    expect(p.text()).toContain('Bloqueadas.');
    expect(p.button()).toBeNull();
    expect(p.alert()).toBeNull();
  });

  it('navegador sem suporte: orienta quem usa iPhone, sem botão', async () => {
    const p = await setup('unsupported');
    expect(p.text()).toContain('adicione o site à Tela de Início');
    expect(p.button()).toBeNull();
  });
});
