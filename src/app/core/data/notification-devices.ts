// Aparelhos (navegadores) em que o administrador ativou as notificações, sem dependência do
// Angular. Testado contra os emuladores (tests/integration/notifications.spec.ts).
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore';

const devices = (db: Firestore, uid: string) => collection(db, 'users', uid, 'notificationDevices');

/** Registra o aparelho (`id` = identificador da instalação no Firebase). */
export async function saveDevice(db: Firestore, uid: string, id: string): Promise<void> {
  await setDoc(doc(devices(db, uid), id), { updatedAt: serverTimestamp() });
}

export async function deleteDevice(db: Firestore, uid: string, id: string): Promise<void> {
  await deleteDoc(doc(devices(db, uid), id));
}

/** Exclusão da conta: nenhum aparelho continua registrado. */
export async function deleteAllDevices(db: Firestore, uid: string): Promise<void> {
  const snap = await getDocs(devices(db, uid));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
}
