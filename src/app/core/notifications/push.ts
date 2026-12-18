// Registro deste navegador no Firebase Cloud Messaging. Carregado sob demanda: só quem ativa
// as notificações baixa este código.
import type { FirebaseApp } from 'firebase/app';
import { getMessaging, onRegistered, register, unregister } from 'firebase/messaging';
import { environment } from '../../../environments/environment';

const WORKER = '/notificacoes-sw.js';
/** O Cloud Messaging não tem emulador: em desenvolvimento, só os avisos com o site aberto. */
const EMULATED_ID = 'emulador-sem-push-0000';

async function worker(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register(WORKER, { updateViaCache: 'none' });
  return navigator.serviceWorker.ready;
}

/** Registra (ou renova) o navegador e devolve o identificador usado no envio. */
export async function registerPush(app: FirebaseApp): Promise<string> {
  const serviceWorkerRegistration = await worker();
  if (environment.useEmulators) return EMULATED_ID;
  const messaging = getMessaging(app);
  return new Promise<string>((resolve, reject) => {
    const stop = onRegistered(messaging, (id) => {
      resolve(id);
      // Na próxima tarefa: o SDK ainda está percorrendo o registro atual.
      setTimeout(stop);
    });
    register(messaging, { serviceWorkerRegistration }).catch((error: unknown) => {
      stop();
      reject(error);
    });
  });
}

export async function unregisterPush(app: FirebaseApp): Promise<void> {
  if (!environment.useEmulators) await unregister(getMessaging(app));
}
