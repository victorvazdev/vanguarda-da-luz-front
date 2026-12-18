/** Registro deste navegador para notificações: de quem é e qual o identificador. */
export interface NotificationDevice {
  uid: string;
  id: string;
}

const KEY = 'vdl-notificacoes';

// O armazenamento pode estar bloqueado pelo navegador: aí as notificações ficam desativadas.
export function readDevice(): NotificationDevice | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as NotificationDevice | null;
    return value?.uid && value.id ? value : null;
  } catch {
    return null;
  }
}

export function rememberDevice(device: NotificationDevice): void {
  localStorage.setItem(KEY, JSON.stringify(device));
}

export function forgetDevice(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nada guardado
  }
}
