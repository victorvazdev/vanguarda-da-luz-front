// Avisa os administradores sobre novas candidaturas, mesmo com o site fechado.
// Roda no GitHub Actions (.github/workflows/notificar-candidaturas.yml) a cada 10 minutos.
//
// Sem dependências: usa as APIs REST do Firestore e do Firebase Cloud Messaging com a
// credencial temporária da conta de serviço, que ignora as Security Rules. O repositório é
// público, e os logs também: nunca escreva aqui dados de candidatos, contas ou aparelhos.
import { pathToFileURL } from 'node:url';
import { applicationNoticeText } from '../src/app/core/models/wow.ts';

export interface Options {
  projectId: string;
  accessToken: string;
  firestoreUrl?: string;
  fcmUrl?: string;
  now?: () => Date;
  /** Espera entre as tentativas de envio, em ms. */
  retryDelay?: number;
}

export interface Summary {
  applications: number;
  delivered: number;
  removed: number;
  failed: number;
}

interface FirestoreDocument {
  name: string;
  fields?: Record<
    string,
    {
      stringValue?: string;
      timestampValue?: string;
      arrayValue?: { values?: { stringValue?: string }[] };
    }
  >;
}

const CURSOR = 'config/applicationNotifications';
const ATTEMPTS = 3;
const PAGE_SIZE = 50;

/** Envia os avisos pendentes. Lança erro se uma candidatura não pôde ser avisada a ninguém. */
export async function notifyNewApplications(options: Options): Promise<Summary> {
  const firestoreUrl = options.firestoreUrl ?? 'https://firestore.googleapis.com';
  const fcmUrl = options.fcmUrl ?? 'https://fcm.googleapis.com';
  const documents = `${firestoreUrl}/v1/projects/${options.projectId}/databases/(default)/documents`;
  const headers = {
    Authorization: `Bearer ${options.accessToken}`,
    'Content-Type': 'application/json',
  };
  const summary: Summary = { applications: 0, delivered: 0, removed: 0, failed: 0 };

  async function firestore<T>(url: string, init: RequestInit = {}): Promise<T | null> {
    const res = await fetch(url, { ...init, headers });
    if (res.status === 404) return null;
    // O corpo do erro pode citar documentos: só o status vai para o log.
    if (!res.ok) throw new Error(`Firestore respondeu ${res.status}`);
    return (await res.json()) as T;
  }

  const saveCursor = (submittedAt: string) =>
    firestore(`${documents}/${CURSOR}`, {
      method: 'PATCH',
      body: JSON.stringify({ fields: { lastSubmittedAt: { timestampValue: submittedAt } } }),
    });

  async function listDevices(): Promise<string[]> {
    const admins = await firestore<FirestoreDocument>(`${documents}/config/admins`);
    const uids = admins?.fields?.['activeAdminUids']?.arrayValue?.values ?? [];
    const lists = await Promise.all(
      uids.map((uid) =>
        firestore<{ documents?: FirestoreDocument[] }>(
          `${documents}/users/${uid.stringValue}/notificationDevices?pageSize=100`,
        ),
      ),
    );
    return lists.flatMap((list) => (list?.documents ?? []).map((d) => d.name));
  }

  /** `gone`: o navegador não existe mais ou cancelou as notificações. */
  async function send(device: string, data: object): Promise<'ok' | 'gone' | 'failed'> {
    const fid = device.slice(device.lastIndexOf('/') + 1);
    for (let attempt = 1; ; attempt++) {
      const { status, unregistered } = await fetch(
        `${fcmUrl}/v1/projects/${options.projectId}/messages:send`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: { fid, data, webpush: { headers: { Urgency: 'high', TTL: '86400' } } },
          }),
        },
      ).then(
        async (res) => ({
          status: res.status,
          // Só este código apaga o registro: um 404 de configuração não pode apagar todos.
          unregistered: res.status === 404 && (await res.text()).includes('"UNREGISTERED"'),
        }),
        () => ({ status: 0, unregistered: false }), // falha de rede
      );
      if (status === 200) return 'ok';
      if (unregistered) return 'gone';
      const temporary = status === 0 || status === 429 || status >= 500;
      if (!temporary || attempt === ATTEMPTS) {
        console.error(`Cloud Messaging respondeu ${status || 'com falha de rede'}`);
        return 'failed';
      }
      await new Promise((done) => setTimeout(done, (options.retryDelay ?? 1000) * 2 ** attempt));
    }
  }

  const cursor = await firestore<FirestoreDocument>(`${documents}/${CURSOR}`);
  const since = cursor?.fields?.['lastSubmittedAt']?.timestampValue;
  if (!since) {
    // Primeira execução: começa a contar agora, sem avisar sobre candidaturas antigas.
    await saveCursor((options.now?.() ?? new Date()).toISOString());
    return summary;
  }

  const rows = await firestore<{ document?: FirestoreDocument }[]>(`${documents}:runQuery`, {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'applications' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'submittedAt' },
            op: 'GREATER_THAN',
            value: { timestampValue: since },
          },
        },
        orderBy: [{ field: { fieldPath: 'submittedAt' }, direction: 'ASCENDING' }],
        limit: PAGE_SIZE,
      },
    }),
  });
  const found = (rows ?? []).flatMap((row) => (row.document ? [row.document] : []));
  if (!found.length) return summary;

  let devices = await listDevices();
  for (const application of found) {
    const text = (field: string) => application.fields?.[field]?.stringValue ?? '';
    const submittedAt = application.fields!['submittedAt'].timestampValue!;
    // Já avaliada antes do aviso: nada a fazer.
    if (text('status') === 'pendente') {
      const uid = application.name.slice(application.name.lastIndexOf('/') + 1);
      const data = {
        title: 'Nova candidatura',
        body: applicationNoticeText({
          characterName: text('characterName'),
          characterSurname: text('characterSurname'),
          characterClass: text('characterClass'),
          game: text('game'),
        }),
        // Igual à usada com o site aberto (notifications.service.ts): não repete o aviso.
        tag: `candidatura-${uid}-${new Date(submittedAt).getTime()}`,
      };
      const results = await Promise.all(devices.map((device) => send(device, data)));
      const gone = devices.filter((_, i) => results[i] === 'gone');
      await Promise.all(
        gone.map((device) => firestore(`${firestoreUrl}/v1/${device}`, { method: 'DELETE' })),
      );
      devices = devices.filter((device) => !gone.includes(device));
      const delivered = results.filter((r) => r === 'ok').length;
      const failed = results.filter((r) => r === 'failed').length;
      summary.applications++;
      summary.delivered += delivered;
      summary.removed += gone.length;
      summary.failed += failed;
      // Ninguém foi avisado: não avança, e a próxima execução tenta de novo.
      if (failed && !delivered) throw new Error('Nenhum aparelho pôde ser avisado');
    }
    await saveCursor(submittedAt);
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const projectId = process.env['PROJECT_ID'];
  const accessToken = process.env['ACCESS_TOKEN'];
  if (!projectId || !accessToken) throw new Error('Faltam PROJECT_ID e ACCESS_TOKEN');
  const s = await notifyNewApplications({ projectId, accessToken });
  console.log(
    `Candidaturas: ${s.applications}. Avisos enviados: ${s.delivered}. ` +
      `Aparelhos removidos: ${s.removed}. Falhas: ${s.failed}.`,
  );
}
