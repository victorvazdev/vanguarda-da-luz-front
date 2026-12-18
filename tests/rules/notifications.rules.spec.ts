import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { beforeEach, describe, it } from 'vitest';
import { account, asUser, asVisitor, seed, useRulesEnv } from './env';

const env = useRulesEnv();
const ID = 'abcdefghijklmnopqrst-_';
const path = (uid: string, id = ID) => `users/${uid}/notificationDevices/${id}`;
const data = () => ({ updatedAt: serverTimestamp() });

beforeEach(async () => {
  await seed(env(), {
    'users/maren': account('maren', { status: 'ativo', role: 'admin' }),
    'users/borin': account('borin', { status: 'ativo', role: 'admin' }),
    'users/elaris': account('elaris', { status: 'ativo' }),
    'users/tavia': account('tavia'),
    'users/antigo': account('antigo', { status: 'desativado' }),
    [path('borin')]: { updatedAt: new Date() },
    [path('antigo')]: { updatedAt: new Date() },
    'config/applicationNotifications': { lastSubmittedAt: new Date() },
  });
});

describe('Aparelhos que recebem notificações (rules)', () => {
  it('administrador registra, renova, lista e remove o próprio aparelho', async () => {
    const db = asUser(env(), 'maren');
    await assertSucceeds(setDoc(doc(db, path('maren')), data()));
    await assertSucceeds(setDoc(doc(db, path('maren')), data()));
    await assertSucceeds(getDocs(collection(db, 'users/maren/notificationDevices')));
    await assertSucceeds(deleteDoc(doc(db, path('maren'))));
  });

  it('membro e conta pendente não registram aparelho', async () => {
    for (const uid of ['elaris', 'tavia', 'antigo']) {
      await assertFails(setDoc(doc(asUser(env(), uid), path(uid)), data()));
    }
  });

  it('ninguém lê, grava ou apaga o aparelho de outra pessoa, nem um administrador', async () => {
    for (const db of [asUser(env(), 'maren'), asUser(env(), 'elaris'), asVisitor(env())]) {
      await assertFails(getDoc(doc(db, path('borin'))));
      await assertFails(getDocs(collection(db, 'users/borin/notificationDevices')));
      await assertFails(setDoc(doc(db, path('borin')), data()));
      await assertFails(deleteDoc(doc(db, path('borin'))));
    }
  });

  it('recusa identificador inválido, campos extras e data diferente da do servidor', async () => {
    const db = asUser(env(), 'maren');
    await assertFails(setDoc(doc(db, path('maren', 'curto')), data()));
    await assertFails(setDoc(doc(db, path('maren')), { ...data(), nome: 'x' }));
    await assertFails(setDoc(doc(db, path('maren')), { updatedAt: new Date(0) }));
  });

  it('quem perdeu o acesso ainda remove o próprio aparelho', async () => {
    await assertSucceeds(deleteDoc(doc(asUser(env(), 'antigo'), path('antigo'))));
  });

  it('o controle do envio não é acessível pelo site', async () => {
    const ref = doc(asUser(env(), 'maren'), 'config/applicationNotifications');
    await assertFails(getDoc(ref));
    await assertFails(setDoc(ref, { lastSubmittedAt: serverTimestamp() }));
  });
});
