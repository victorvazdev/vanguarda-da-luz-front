// Candidaturas que chegam enquanto o site está aberto, sem dependência do Angular.
// Testado contra os emuladores (tests/integration/notifications.spec.ts).
import {
  collection,
  onSnapshot,
  query,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { fromData, type Application } from './applications';

/**
 * Chama `next` para cada candidatura que se torna pendente (envio ou reenvio) depois do
 * início. As que já estavam pendentes não são informadas.
 */
export function watchNewApplications(
  db: Firestore,
  next: (application: Application) => void,
  error: (e: unknown) => void,
): Unsubscribe {
  let started = false;
  return onSnapshot(
    query(collection(db, 'applications'), where('status', '==', 'pendente')),
    // Sem conexão, a primeira resposta vem vazia do cache; só vale a partir da do servidor.
    { includeMetadataChanges: true },
    (snap) => {
      if (started) {
        for (const change of snap.docChanges()) {
          if (change.type === 'added') next(fromData(change.doc.id, change.doc.data()));
        }
      } else if (!snap.metadata.fromCache) {
        started = true;
      }
    },
    error,
  );
}
