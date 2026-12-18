# Vanguarda da Luz — front-end

Site da guilda de World of Warcraft **Vanguarda da Luz**: Angular 22 (standalone, zoneless, TypeScript estrito), Firebase Authentication, Cloud Firestore e Firebase Hosting no plano Spark (sem Cloud Functions nem Storage).

Fontes de verdade: [`docs/criterios-de-aceite.md`](docs/criterios-de-aceite.md) e [`docs/prototipo.pdf`](docs/prototipo.pdf).

## Pré-requisitos

- Node.js 22+ e npm
- Java 21+ (para o emulador do Firestore)

```bash
npm install
```

## Desenvolvimento

Em dois terminais:

```bash
npm run emulators   # Auth :9099, Firestore :8080, Hosting :5050, Emulator UI :4000
npm start           # http://localhost:4200
```

Em desenvolvimento o app usa o projeto `demo-vanguarda-da-luz` e se conecta somente aos emuladores; nada vai para a nuvem. A Emulator UI (http://127.0.0.1:4000) mostra usuários e documentos.

No emulador, o "e-mail" de redefinição de senha não é enviado: o link aparece no terminal dos emuladores e aponta para a página do próprio emulador. Para abrir o link equivalente na página do app:

```bash
npm run dev:reset-link -- email@exemplo.com
```

Para popular os emuladores com dados de exemplo (um administrador e candidatos nos dois jogos; senha `segredo123`):

```bash
npm run dev:seed   # admin: maren@vanguarda.test
```

## Verificações

| Comando                  | O que faz                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `npm run lint`           | ESLint (TypeScript e templates, incluindo regras de acessibilidade)                                                      |
| `npm run test:ci`        | Testes de unidade (Vitest)                                                                                               |
| `npm run test:emulators` | Testes das Security Rules e dos fluxos Auth + Firestore, em emuladores próprios (`firebase.test.json`, portas 9199/8180) |
| `npm run build`          | Build de produção                                                                                                        |
| `npm run check`          | Tudo acima, em sequência                                                                                                 |

Os testes usam emuladores separados dos de desenvolvimento, então podem rodar com `npm run emulators` ligado sem apagar seus dados.

Para testar no navegador sem tocar nos dados de desenvolvimento, `npm run e2e:serve` gera um build apontando para os emuladores de teste e o serve em http://127.0.0.1:5150.

## Estrutura

```
src/app/
  core/        firebase, sessão e guards, conteúdo da guilda, rotas auxiliares
  layout/      cabeçalho (menu por perfil) e rodapé (redes sociais)
  features/    páginas, carregadas sob demanda (lazy loading)
src/styles/    design tokens e estilos globais
firestore.rules       Security Rules (negam tudo por padrão)
tests/rules/          testes das Security Rules
tests/integration/    fluxos contra os emuladores (cadastro, …)
```

Textos fixos da guilda ainda pendentes ficam entre colchetes em `src/app/core/content/guild-content.ts`. História, valores, facção, servidor no Retail, rulesets no WoW Forever e os links das redes sociais são editados no site, em **Administração > Guilda** e **Administração > Redes sociais** (documentos `site/guild` e `site/social` no Firestore). Até o primeiro salvamento, o rodapé usa os links oficiais definidos em `src/app/core/content/site-content.ts`, e a página inicial mostra somente a facção (Aliança) e os rulesets (Normal e JxJ).

## Produção

Projeto Firebase: `vanguarda-da-luz` (padrão em `.firebaserc`). A configuração do app web fica em `src/environments/environment.prod.ts`.

Configuração única no Console do Firebase, em **Authentication > Modelos > Redefinição de senha**:

1. Em **Personalizar URL de ação**, informe `https://vanguarda-da-luz.web.app/redefinir-senha` (ou o domínio próprio do site). Sem isso, o link abre a página padrão do Firebase, que aceita senhas com 6 caracteres em vez de 8. A mesma URL vale para os e-mails de troca de e-mail (confirmar o novo endereço e desfazer a troca): o app encaminha esses links para `/confirmar-email`.
2. Selecione o idioma **Português (Brasil)** no modelo de redefinição de senha e nos modelos de alteração de e-mail. O app já envia `pt-BR`.

### Primeiro administrador

O primeiro administrador é definido manualmente, uma única vez:

1. Cadastre-se pelo site normalmente e envie uma candidatura (ela vira o personagem principal).
2. No Console do Firebase, em **Firestore**, edite os documentos com o seu `uid`:
   - `users/{uid}`: `status` = `ativo` e `role` = `admin`;
   - `applications/{uid}`: `status` = `aprovada`;
   - crie `members/{uid}` com `username` (igual ao de `users`), `active` = `true`, `joinedAt` (data atual), `approvedBy` (o próprio `uid`) e o mapa `mainCharacter` com os campos de personagem da candidatura (`game`, `characterName`, `characterClass`, `characterRole` e `server` ou `characterSurname` + `ruleset`). O nível não entra aqui: depois, em **Minha conta**, edite o personagem principal e informe o nível.
   - crie `config/admins` com o campo `activeAdminUids` (array) contendo o seu `uid`. Essa lista guarda os administradores ativos e impede que a guilda fique sem nenhum.
3. Saia e entre novamente. O menu **Administração** aparece.
4. Em **Administração > Guilda**, escreva a história, os valores e o servidor no Retail.

A partir daí, novos membros e administradores são definidos pelo próprio site.

### Notificações de candidaturas

Em **Administração > Candidaturas**, cada administrador pode ativar as notificações no navegador em uso. Com o site aberto, o próprio site avisa na hora. Com ele fechado, quem avisa é a tarefa [`notificar-candidaturas.yml`](.github/workflows/notificar-candidaturas.yml) do GitHub Actions, que roda a cada 10 minutos (o GitHub pode atrasar) e envia pelo Firebase Cloud Messaging, gratuito no plano Spark. O aviso leva só o nome do personagem, a classe e o jogo.

Nenhuma chave fica salva no GitHub: o Google confia no arquivo da tarefa, na branch `main` deste repositório, e entrega uma credencial de 5 minutos a cada execução. Configuração única, no [Cloud Shell](https://shell.cloud.google.com/?project=vanguarda-da-luz) com a conta dona do projeto:

```bash
gcloud config set project vanguarda-da-luz

gcloud services enable fcm.googleapis.com fcmregistrations.googleapis.com \
  firebaseinstallations.googleapis.com iamcredentials.googleapis.com sts.googleapis.com

# Conta de serviço só desta tarefa: Firestore e envio de notificações.
gcloud iam service-accounts create notificar-candidaturas \
  --display-name="Notificar candidaturas"
gcloud iam roles create enviarNotificacoes --project=vanguarda-da-luz \
  --title="Enviar notificações" --permissions=cloudmessaging.messages.create
SA=notificar-candidaturas@vanguarda-da-luz.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding vanguarda-da-luz --condition=None \
  --member="serviceAccount:$SA" --role=roles/datastore.user
gcloud projects add-iam-policy-binding vanguarda-da-luz --condition=None \
  --member="serviceAccount:$SA" --role=projects/vanguarda-da-luz/roles/enviarNotificacoes

# Confiança somente neste repositório (pelo ID, que não muda), neste arquivo e na main.
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc notificar-candidaturas \
  --location=global --workload-identity-pool=github \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.workflow_ref=assertion.workflow_ref" \
  --attribute-condition="assertion.repository_id == '1445989454' && assertion.workflow_ref == 'victorvazdev/vanguarda-da-luz-front/.github/workflows/notificar-candidaturas.yml@refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/346692288233/locations/global/workloadIdentityPools/github/attribute.workflow_ref/victorvazdev/vanguarda-da-luz-front/.github/workflows/notificar-candidaturas.yml@refs/heads/main"
```

Depois, em **Settings > Secrets and variables > Actions > Variables** do repositório no GitHub, crie as variáveis abaixo (não são segredos). Sem elas, a tarefa é ignorada.

| Variável                       | Valor                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `NOTIFICACOES_WIF_PROVIDER`    | `projects/346692288233/locations/global/workloadIdentityPools/github/providers/notificar-candidaturas` |
| `NOTIFICACOES_SERVICE_ACCOUNT` | `notificar-candidaturas@vanguarda-da-luz.iam.gserviceaccount.com`                                      |

Com o arquivo já na `main`, rode a tarefa uma vez em **Actions > Notificar candidaturas > Run workflow**: a primeira execução só marca o ponto de partida, e as candidaturas seguintes geram aviso. Renomear o repositório ou o arquivo da tarefa exige atualizar a condição acima.

- O GitHub desativa tarefas agendadas após 60 dias sem atividade no repositório e avisa por e-mail; para reativar, abra a tarefa em **Actions** e clique em **Enable workflow**.
- No iPhone e no iPad, as notificações só funcionam com o site adicionado à Tela de Início.
- Os logs da tarefa são públicos e mostram apenas contagens.
- Nos emuladores não há envio com o site fechado (o Cloud Messaging não tem emulador); o aviso com o site aberto funciona.

### Exclusão de conta

A pessoa exclui a própria conta em **Minha conta > Excluir conta**, sem Cloud Functions (plano Spark). O processo roda no navegador, em etapas que podem ser retomadas (ver `src/app/core/auth/account-deletion.ts`):

1. `users/{uid}.status` passa a `excluindo`: a conta perde o acesso de membro, sai de `config/admins` (o último administrador ativo não pode sair) e `members/{uid}.active` fica `false`.
2. As presenças em eventos futuros e ativos e os aparelhos registrados para notificações são apagados.
3. Num único lote: `applications/{uid}` e `usernames/{chave}` são apagados, `members/{uid}` perde o `username` e recebe `deletedAt`, e `users/{uid}` vira o registro mínimo `{ status: 'excluido', deletedAt }`.
4. O login é excluído do Firebase Authentication.

As Security Rules exigem login recente (`auth_time` de até 5 minutos) nas etapas 1 e 3. Se o processo parar no meio, a pessoa só consegue concluir a exclusão no próximo login. Personagens (`members/{uid}/characters`) e presenças em eventos passados continuam, sem dados pessoais.

Se a última etapa falhar e a pessoa não voltar, o e-mail fica no Authentication sem nenhum outro dado. Para removê-lo, procure em **Firestore** a conta com `status` = `excluido` e apague o usuário com o mesmo UID em **Authentication > Usuários**.
