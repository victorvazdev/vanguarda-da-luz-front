import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notifyNewApplications } from '../../scripts/notificar-candidaturas';
import { deleteAccount } from '../../src/app/core/auth/account-deletion';
import { signUp } from '../../src/app/core/auth/sign-up';
import { submitApplication, type Application } from '../../src/app/core/data/applications';
import { watchNewApplications } from '../../src/app/core/data/new-applications';
import { deleteDevice, saveDevice } from '../../src/app/core/data/notification-devices';
import { rejectApplication } from '../../src/app/core/data/review';
import { PROJECT_ID, adminGet, adminPatch, useEmulators, type Client } from './emulators';

const client = useEmulators();
const PASSWORD = 'segredo123';
const CELULAR = 'celular-da-maren-00000';
const COMPUTADOR = 'computador-da-maren-00';
const BORIN = 'computador-do-borin-00';

type Person = Client & { uid: string };

async function register(username: string): Promise<Person> {
  const c = client();
  const email = `${username.toLowerCase()}@example.com`;
  const result = await signUp(c.auth, c.db, { username, email, password: PASSWORD });
  if (!result.ok) throw new Error(result.error);
  return { ...c, uid: result.uid };
}

async function admins(...names: string[]): Promise<Person[]> {
  const people: Person[] = [];
  for (const name of names) people.push(await register(name));
  for (const p of people) await adminPatch(`users/${p.uid}`, { status: 'ativo', role: 'admin' });
  await adminPatch('config/admins', { activeAdminUids: people.map((p) => p.uid) });
  return people;
}

async function apply(p: Person, characterName = 'Tavia') {
  const result = await submitApplication(p.db, p.uid, {
    game: 'forever',
    characterName,
    characterSurname: 'Vale',
    ruleset: 'normal',
    characterClass: 'mago',
    characterRole: 'dano',
    professions: [],
    battleTag: 'Segredo#1234',
    motivation: 'Motivo particular.',
  });
  if (!result.ok) throw new Error(result.error);
}

interface Message {
  fid: string;
  data: { title: string; body: string; tag: string };
}

/** Cloud Messaging simulado: guarda os avisos e responde conforme o aparelho. */
let server: Server;
let sent: Message[];
let answers: Record<string, { status: number; body?: string }[]>;

beforeEach(async () => {
  sent = [];
  answers = {};
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { message } = JSON.parse(body) as { message: Message };
      const answer = answers[message.fid]?.shift() ?? { status: 200 };
      if (answer.status === 200) sent.push(message);
      res.writeHead(answer.status, { 'Content-Type': 'application/json' });
      res.end(answer.body ?? '{}');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

const run = () =>
  notifyNewApplications({
    projectId: PROJECT_ID,
    accessToken: 'owner',
    firestoreUrl: `http://${process.env['FIRESTORE_EMULATOR_HOST'] ?? '127.0.0.1:8180'}`,
    fcmUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    retryDelay: 1,
  });

/** Começa a contar antes das candidaturas do teste. */
const startCounting = () =>
  adminPatch('config/applicationNotifications', { lastSubmittedAt: new Date(0) });

describe('Envio das notificações de candidaturas (emuladores)', () => {
  it('a primeira execução não avisa sobre candidaturas antigas', async () => {
    const [maren] = await admins('Maren');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await apply(await register('Antiga'));
    await run();
    expect(sent).toEqual([]);
    await apply(await register('Nova'));
    await run();
    expect(sent).toHaveLength(1);
  });

  it('avisa uma vez cada aparelho de cada administrador, sem dados privados', async () => {
    const [maren, borin] = await admins('Maren', 'Borin');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await saveDevice(maren.db, maren.uid, COMPUTADOR);
    await saveDevice(borin.db, borin.uid, BORIN);
    await startCounting();
    await apply(await register('Candidata'));

    expect(await run()).toEqual({ applications: 1, delivered: 3, removed: 0, failed: 0 });
    expect(sent.map((m) => m.fid).sort()).toEqual([CELULAR, COMPUTADOR, BORIN].sort());
    expect(sent[0].data.title).toBe('Nova candidatura');
    expect(sent[0].data.body).toBe('Tavia Vale, Mago · WoW Forever');
    const everything = JSON.stringify(sent);
    for (const secret of ['Segredo#1234', 'Motivo', '@example.com', 'Candidata']) {
      expect(everything).not.toContain(secret);
    }

    await run();
    expect(sent).toHaveLength(3);
  });

  it('não avisa quem deixou de ser administrador nem quem desativou', async () => {
    const [maren, borin] = await admins('Maren', 'Borin');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await saveDevice(maren.db, maren.uid, COMPUTADOR);
    await saveDevice(borin.db, borin.uid, BORIN);
    await deleteDevice(maren.db, maren.uid, COMPUTADOR);
    await adminPatch('config/admins', { activeAdminUids: [maren.uid] });
    await startCounting();
    await apply(await register('Candidata'));
    await run();
    expect(sent.map((m) => m.fid)).toEqual([CELULAR]);
  });

  it('ignora a já avaliada e avisa de novo no reenvio após recusa', async () => {
    const [maren] = await admins('Maren');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await startCounting();
    const p = await register('Candidata');
    await apply(p);
    expect(await rejectApplication(maren.db, maren.uid, p.uid)).toEqual({ ok: true });
    await run();
    expect(sent).toEqual([]);
    await apply(p, 'Lioren');
    await run();
    expect(sent.map((m) => m.data.body)).toEqual(['Lioren Vale, Mago · WoW Forever']);
  });

  it('remove só o aparelho que não existe mais', async () => {
    const [maren] = await admins('Maren');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await saveDevice(maren.db, maren.uid, COMPUTADOR);
    await startCounting();
    answers[CELULAR] = [
      { status: 404, body: '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}' },
    ];
    await apply(await register('Candidata'));
    expect(await run()).toMatchObject({ delivered: 1, removed: 1 });
    expect(await adminGet(`users/${maren.uid}/notificationDevices/${CELULAR}`)).toBeNull();
    expect(await adminGet(`users/${maren.uid}/notificationDevices/${COMPUTADOR}`)).not.toBeNull();
  });

  it('um 404 de configuração não apaga aparelhos, e a execução seguinte tenta de novo', async () => {
    const [maren] = await admins('Maren');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await startCounting();
    answers[CELULAR] = [{ status: 404, body: '{"error":{"status":"NOT_FOUND"}}' }];
    await apply(await register('Candidata'));
    await expect(run()).rejects.toThrow('Nenhum aparelho');
    expect(await run()).toMatchObject({ delivered: 1 });
  });

  it('tenta de novo na mesma execução quando a falha é temporária', async () => {
    const [maren] = await admins('Maren');
    await saveDevice(maren.db, maren.uid, CELULAR);
    await startCounting();
    answers[CELULAR] = [{ status: 503 }, { status: 429 }];
    await apply(await register('Candidata'));
    expect(await run()).toMatchObject({ delivered: 1, failed: 0 });
  });
});

describe('Aviso com o site aberto (emuladores)', () => {
  it('informa envios e reenvios, mas não as candidaturas que já estavam pendentes', async () => {
    const [maren] = await admins('Maren');
    await apply(await register('Antiga'), 'Antiga');
    const seen: Application[] = [];
    const errors: unknown[] = [];
    const stop = watchNewApplications(
      maren.db,
      (a) => seen.push(a),
      (e) => errors.push(e),
    );
    const names = () => seen.map((a) => a.characterName);
    // O envio só conta depois da primeira resposta do servidor.
    await new Promise((done) => setTimeout(done, 500));

    const p = await register('Candidata');
    await apply(p, 'Lioren');
    await vi.waitFor(() => expect(names()).toEqual(['Lioren']), 5000);
    await rejectApplication(maren.db, maren.uid, p.uid);
    await apply(p, 'Tavia');
    await vi.waitFor(() => expect(names()).toEqual(['Lioren', 'Tavia']), 5000);
    expect(errors).toEqual([]);
    stop();
  });
});

describe('Aparelhos e exclusão da conta (emuladores)', () => {
  it('excluir a conta remove os aparelhos registrados', async () => {
    const [maren] = await admins('Maren', 'Borin');
    await saveDevice(maren.db, maren.uid, CELULAR);
    expect(await deleteAccount(maren.auth, maren.db, PASSWORD)).toEqual({ ok: true });
    expect(await adminGet(`users/${maren.uid}/notificationDevices/${CELULAR}`)).toBeNull();
  });
});
