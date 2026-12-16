# Instalar no alojamento Linux (cPanel) da Domínios.pt

Este guia põe a Teoria Workflow a correr em dois endereços do plano de alojamento Linux (cPanel), sem servidor próprio: **produção**, onde a equipa trabalha, e **desenvolvimento**, onde experimentas as mudanças antes de chegarem à equipa. A plataforma usa a função "Setup Node.js App" do cPanel. Cada ambiente leva uns 20 minutos a montar.

## 0. Antes de começar: confirmar a versão do Node.js

A plataforma precisa de **Node.js 22.13 ou mais recente** (serve o 22 mais recente ou o 24). No cPanel abre **Setup Node.js App → Create Application** e vê a lista "Node.js version". Se só existirem versões mais antigas (20, 18…), pára aqui e avisa: nesse caso o alojamento não serve e há alternativas (VPS, ou o servidor de casa).

Confirma também, no mesmo sítio, que o plano deixa criar mais do que uma aplicação Node.js (são duas, uma por ambiente).

## 1. Os dois ambientes

Cada ambiente é independente: tem o seu subdomínio, a sua pasta da aplicação, a sua pasta de dados (base de dados, cópias e ficheiros anexados) e o seu `.env`. Os nomes abaixo são uma convenção que o resto do guia (e a publicação automática) assume; usa-os tal e qual.

| | Produção | Desenvolvimento |
|---|---|---|
| Subdomínio | `workflow.teudominio.pt` | `workflow-dev.teudominio.pt` |
| Pasta da aplicação | `teoria-workflow` | `teoria-workflow-dev` |
| Pasta dos dados | `teoria-workflow-dados` | `teoria-workflow-dev-dados` |
| Pasta do repositório (só na alternativa do passo 10) | `teoria-workflow-repo` | `teoria-workflow-dev-repo` |
| Ramo do GitHub | `main` | `dev` |
| Modelo do `.env` | `env.cpanel.exemplo` | `env.cpanel-dev.exemplo` |
| Emails | opcionais (passo 7) | nunca (para não avisar colegas por engano) |
| Notificações no telemóvel e no computador | sim (passo 8) | sim (passo 8), é onde se experimentam primeiro |

Recomendo montar primeiro o de **desenvolvimento**: serve para confirmar, sem risco, que o alojamento aguenta a plataforma (versão do Node, chat em direto). Só depois repetes tudo para a produção.

Os passos 2 a 6 descrevem a produção; para o desenvolvimento são os mesmos, com os nomes da coluna da direita.

## 2. Domínio ou subdomínio

Em **Domains** (ou **Subdomains**) cria o subdomínio. A pasta que o cPanel sugerir para o domínio pode ficar como está: a aplicação não serve ficheiros a partir dela. O HTTPS gratuito (AutoSSL) é ativado sozinho; pode demorar alguns minutos.

## 3. Enviar os ficheiros

No **Gestor de Ficheiros**, na tua pasta pessoal (ao lado de `public_html`, não dentro dela):

1. Cria a pasta da aplicação (`teoria-workflow`) e a pasta dos dados (`teoria-workflow-dados`).
2. Entra na pasta da aplicação, carrega o ficheiro `teoria-workflow-cpanel.zip` e extrai-o aí (botão **Extract**). Ficam lá o `app.cjs`, o `server.js`, a pasta `lib`, a pasta `public` e o `package.json`.
3. Apaga o `.zip`.

## 4. Criar a aplicação Node.js

Em **Setup Node.js App → Create Application**:

- **Node.js version:** a mais recente que seja 22.13 ou superior.
- **Application mode:** Production (também no desenvolvimento).
- **Application root:** `teoria-workflow` (ou `teoria-workflow-dev`)
- **Application URL:** o subdomínio do passo 2.
- **Application startup file:** `app.cjs`

Carrega em **Create** e depois em **Run NPM Install** (instala o `nodemailer`, que envia os emails, e o `web-push`, que envia as notificações no telemóvel e no computador). Sempre que o `package.json` mudar, repete o **Run NPM Install** e o **Restart**.

## 5. Definições

Na pasta da aplicação, renomeia o modelo do `.env` (o `env.cpanel.exemplo`, ou o `env.cpanel-dev.exemplo` no desenvolvimento) para `.env` (ativa "Mostrar ficheiros ocultos") e edita-o: `APP_URL`, `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` e `DATA_DIR`. O `DATA_DIR` é o caminho completo da pasta dos dados, normalmente `/home/O_TEU_UTILIZADOR/teoria-workflow-dados` (`…-dev-dados` no desenvolvimento). Nunca apontes os dois ambientes para a mesma pasta de dados.

## 6. Arrancar e entrar

Volta a **Setup Node.js App** e carrega em **Restart**. Abre o endereço (`https://workflow.teudominio.pt`) e entra com o `ADMIN_EMAIL` e a palavra-passe que puseste no `.env`. Muda-a logo no teu perfil (clica na tua foto, **Mudar palavra-passe**) e depois apaga a linha `ADMIN_PASSWORD` do `.env`: a que lá está fica escrita em texto simples. Para ver se está viva, abre `/healthz` no mesmo endereço (deve mostrar `{"ok":true}`).

Teste da parte "em direto": abre a plataforma em dois browsers com contas diferentes e escreve no chat de um; a mensagem tem de aparecer no outro sem recarregar. (No desenvolvimento começas só com a tua conta de administrador: cria uma segunda conta de teste nas Definições.)

## 7. Emails (só na produção, opcional)

Os emails são avisos que chegam à caixa de correio de cada pessoa (pedidos de aprovação e respostas, e, se a pessoa quiser, atualizações das tarefas e convites e lembretes de reuniões). Cada pessoa recebe-os no email com que tem conta na plataforma: **não é preciso criar nada no cPanel por cada pessoa**. A única conta de email que se cria no cPanel é a que **envia**, `workflow@poderdapoupanca.pt`.

1. No cPanel, **Email Accounts → Create**: `workflow@poderdapoupanca.pt`, com uma palavra-passe forte (guarda-a só para o passo 3; não a escrevas em mensagens nem no GitHub).
2. Em **Email Deliverability**, procura `poderdapoupanca.pt`: deve estar com visto verde (SPF e DKIM). Se disser "Repair" ou "Manage", carrega e aceita a reparação que o cPanel propõe. Sem isto, os emails podem ir parar ao lixo de quem os recebe.
3. No `.env` da produção, tira o `#` às linhas SMTP e preenche a palavra-passe:

```
SMTP_HOST=mail.poderdapoupanca.pt
SMTP_PORT=465
SMTP_SECURE=1
SMTP_USER=workflow@poderdapoupanca.pt
SMTP_PASS=a-palavra-passe-da-conta
MAIL_FROM=Teoria Workflow <workflow@poderdapoupanca.pt>
```

4. Em **Setup Node.js App**, na aplicação da produção, **Run NPM Install** (instala o `nodemailer`) e **Restart**.
5. Na plataforma, como administrador, abre **Definições → Email e dados** e carrega em **Enviar email de teste para mim**. Se falhar, a mensagem de erro do servidor de email aparece ali. Se o email chegar ao lixo, marca-o como "Não é spam" e confirma o passo 2.
6. Cada pessoa escolhe no seu perfil (**Avisos por email**) o que quer receber.

O ambiente de desenvolvimento fica sem SMTP de propósito: sem `SMTP_HOST` a plataforma funciona na mesma, os avisos ficam só dentro dela, e ninguém recebe emails de testes.

## 8. Notificações no telemóvel e no computador

São os avisos que aparecem no ecrã do telemóvel ou do computador, mesmo com a plataforma fechada: pedidos de aprovação e de tarefa, atualizações de tarefas, reuniões e lembretes, mensagens privadas e (se a pessoa quiser) o chat da equipa. Funcionam no iPhone, no Android e no computador, e **não precisam de nenhuma conta nem serviço pago**: o servidor gera sozinho as chaves que o identificam perante a Apple, a Google e a Mozilla e guarda-as na base de dados do ambiente.

Do lado do alojamento só há uma coisa a fazer: **Run NPM Install** e **Restart** na aplicação (passo 4), para instalar o `web-push`. Se esquecer, o botão de ativar no perfil avisa que o servidor ainda não tem as notificações instaladas. O resto faz-se na plataforma, em cada dispositivo:

1. **Android e computador (Chrome, Edge, Firefox):** abre a plataforma, clica na tua foto, vai a **Notificações no telemóvel e no computador**, carrega em **Ativar neste dispositivo** e aceita o pedido do browser. **Enviar teste** mostra logo uma notificação.
2. **iPhone e iPad (iOS 16.4 ou mais recente):** a Apple só deixa receber notificações a páginas que estejam no ecrã principal. No Safari, toca em **Partilhar → Adicionar ao ecrã principal** (se quiseres, muda o nome, por exemplo para "Workflow DEV" no desenvolvimento, para não confundires os dois ambientes), abre a plataforma **a partir desse novo ícone**, entra com a tua conta e faz o mesmo que no ponto 1.
3. Cada pessoa escolhe quais quer receber (pedidos de aprovação e de tarefa, atualizações, mensagens privadas, chat da equipa; este último vem desligado). **Cada dispositivo ativa-se a si próprio**: quem tem telemóvel e computador ativa os dois.

Regras que convém saber: não recebes notificação de uma ação tua; se tens a plataforma aberta e à vista num dispositivo, não chega notificação a nenhum dos teus dispositivos (já a estás a ver); as mensagens privadas e do chat nunca levam o texto (só "enviou-te uma mensagem privada", para ninguém ler o conteúdo no ecrã bloqueado); terminar a sessão num dispositivo desliga as notificações desse dispositivo para a tua conta. Quando o sistema o permite, o ícone da aplicação mostra o número de avisos e mensagens por ler.

Cada ambiente tem as suas próprias chaves, por isso as notificações do desenvolvimento e as da produção são independentes: um dispositivo que ativaste no desenvolvimento tens de o ativar outra vez na produção.

## 9. Cópias de segurança

Tudo o que interessa está na pasta dos dados: a base de dados, uma cópia completa por dia (`backups`, as últimas 30) e os ficheiros anexados (`uploads`). Como está na tua pasta pessoal, as cópias automáticas do alojamento (JetBackup, no cPanel) apanham-na; confirma lá que está ligado e com que frequência. As cópias diárias contêm as mensagens privadas e as palavras-passe cifradas: trata-as com o mesmo cuidado que a base de dados. Além disso, o administrador pode descarregar a cópia em JSON nas Definições (essa não leva as mensagens privadas nem os ficheiros). A prioridade é a produção; o desenvolvimento só tem dados de teste.

## 10. Atualizar pelo GitHub (recomendado)

Depois de os dois ambientes estarem a funcionar com o `.zip`, as atualizações seguintes passam a vir do GitHub, sem abrires o cPanel. O repositório leva um fluxo (`.github/workflows/deploy.yml`) que, a cada push:

1. corre os testes; se algum falhar, nada é publicado;
2. prepara só os ficheiros que a aplicação precisa (sem `web/`, `test/` nem ficheiros de Docker);
3. envia-os por FTP (cifrado) para a pasta do ambiente certo: o ramo `dev` vai para o desenvolvimento e o ramo `main` para a produção;
4. muda um ficheiro que faz o Passenger reiniciar a aplicação.

Não toca no `.env`, em `node_modules` nem nos dados. Funciona com repositório público ou privado e não precisa de terminal no cPanel. A pasta `public`, com a interface já compilada, tem de estar no repositório (está).

Preparação, uma só vez por ambiente (começa pelo desenvolvimento):

1. No cPanel, **FTP Accounts**: cria uma conta, por exemplo `deploy-dev` (a produção: `deploy-prod`), com uma palavra-passe forte (guarda-a só para o passo 3). Em **Directory** escreve a pasta da aplicação: `teoria-workflow-dev` (a produção: `teoria-workflow`). Assim a conta só chega a essa pasta. Depois de criada, em **Configure FTP Client** (ou "Manual Settings") vê o nome do servidor FTP e a porta (normalmente 21). O utilizador completo é o que o cPanel mostra, com o `@` e o domínio.
2. No GitHub, abre o repositório e vai a **Settings → Secrets and variables → Actions → New repository secret**. Cria estes segredos (os dois últimos só quando fizeres a produção):
   - `FTP_SERVER`: o nome do servidor FTP do passo anterior;
   - `FTP_USER_DEV` e `FTP_PASS_DEV`: o utilizador completo e a palavra-passe da conta do desenvolvimento;
   - `FTP_USER_PROD` e `FTP_PASS_PROD`: o mesmo, para a produção.
3. No teu computador, cria o ramo `dev` uma vez: `git switch -c dev`, faz commit do que estiver por commitar e `git push -u origin dev`. O ramo `main` é a produção. Faz isto só depois dos segredos do passo 2, senão a primeira publicação falha por falta de credenciais (os testes correm na mesma).
4. O push ao `dev` põe o fluxo a correr sozinho. Em **Actions** no GitHub vês os testes e depois o envio. No desenvolvimento não há risco: envia os mesmos ficheiros que já lá estão. A opção **Run workflow → Só simular** (mostra o que seria enviado, sem enviar nada) só aparece no GitHub depois de o fluxo existir no ramo `main`, por isso fica para mais tarde, para a produção.

O dia a dia:

1. Trabalhas e fazes commit no ramo `dev`, e push (o commit e o push são teus; eu deixo a pasta do projeto com a interface compilada).
2. Em poucos minutos o desenvolvimento está atualizado. O separador **Actions** mostra se passou (visto verde) ou falhou. Experimentas em `workflow-dev.poderdapoupanca.pt`.
3. Quando está bem, passas para a produção: `git switch main`, `git merge dev`, `git push`, e `git switch dev` para voltar a trabalhar. A produção atualiza-se sozinha. Atenção: qualquer push para `main` publica na produção.
4. Se o `package.json` mudar, o registo da publicação mostra um aviso amarelo: depois, em **Setup Node.js App** de cada ambiente, carrega em **Run NPM Install** e em **Restart**.

Notas. O envio usa FTP cifrado (FTPS) sem verificar a identidade do servidor, o que é habitual em alojamento partilhado; por isso a conta de FTP só deve ter acesso à pasta da aplicação, como no passo 1. Se o envio falhar com erro de ligação ou de certificado, o registo da publicação diz qual; manda-me o texto. Uma mudança que precise de uma nova tabela ou coluna na base de dados aplica-se sozinha quando a aplicação reinicia, em cada ambiente com a sua base de dados. O desenvolvimento serve também para ver isso a acontecer sem risco antes de chegar à produção.

Alternativa sem FTP: o **Git Version Control** do cPanel pode ir buscar o repositório, e o `.cpanel.yml` que está no repositório diz-lhe o que copiar (a pasta da aplicação deduz-se do nome da pasta do repositório no cPanel: `teoria-workflow-dev-repo` publica em `teoria-workflow-dev`). Mas só funciona com repositório público ou com acesso terminal ativado, e é preciso carregar em **Update from Remote** e **Deploy HEAD Commit** em cada atualização.

## 11. Atualizar com o .zip (alternativa)

Envia o novo `.zip` para a pasta da aplicação, apaga antes a pasta `public` antiga, extrai o `.zip` por cima e em **Setup Node.js App** carrega em **Restart** (e em **Run NPM Install** só se o `package.json` tiver mudado). Não toques no `.env` nem na pasta dos dados.

## Se algo não correr bem

- **Página de erro do cPanel ou "Incomplete response":** em **Setup Node.js App** abre a aplicação e vê o registo de erros (stderr). Um erro de "node:sqlite" quer dizer que a versão do Node é anterior à 22.13.
- **A página abre mas não entra:** confirma que o `APP_URL` tem exatamente o endereço que escreves no browser, com `https`.
- **Esqueceste-te da palavra-passe do administrador:** no **Terminal** do cPanel, dentro da pasta da aplicação (com o ambiente virtual da aplicação ativado, como o botão da aplicação indica), corre `node server.js --set-password o-teu@email.pt nova-palavra-passe`.
- **Mexeste no ambiente errado:** os dois têm o mesmo aspeto. Confirma sempre o endereço na barra do browser antes de criares ou apagares alguma coisa.

## O que convém saber deste tipo de alojamento

O cPanel pode pôr a aplicação a dormir quando ninguém a usa e acordá-la ao primeiro acesso; a manutenção diária e a renovação do mês correm no arranque, por isso não se perde nada. É um alojamento partilhado, com limites de processos e de memória, e dois ambientes ocupam o dobro: para três pessoas chega bem, mas se as atualizações em direto falharem muitas vezes, ou os acessos ficarem lentos, o passo seguinte é um VPS ou o servidor de casa (o guia do Docker está no README).

## 9. Lembretes das reuniões, eventos e estados (remoto ou escritório)

Esta versão acrescenta uma migração da base de dados (versão 8): corre sozinha no primeiro arranque, por isso basta **Restart** na aplicação (e **Run NPM Install** se o `package.json` mudou). A aplicação já guarda uma cópia diária da base de dados, mas, como em qualquer migração, convém garantir que a cópia de hoje existe antes de reiniciar. As aprovações pendentes passam a ser vistas por quem pediu a tarefa e pelos comandantes.

Cada reunião lembra os participantes **um dia antes** (email, sino e computador) e **15 minutos antes** (sino e computador, sem email). Para mudar estas horas, ou desligar um dos lembretes com `0`, acrescenta ao `.env` (os modelos já trazem estas linhas):

```
MEETING_REMINDER_EARLY_H=24
MEETING_REMINDER_MIN=15
```

O lembrete de um dia antes só sai por email na produção (o desenvolvimento não tem SMTP). O aviso no computador só chega a quem tiver carregado em **Ativar neste dispositivo** no perfil. Cada pessoa liga ou desliga, no perfil, os emails de reuniões e os avisos de reuniões no computador. Os eventos e os estados remoto/escritório não precisam de configuração.

O som dos avisos com a plataforma aberta não precisa de configuração: cada pessoa liga ou desliga no perfil, em "Som neste dispositivo". O som da janelinha com a plataforma fechada é o do sistema (Windows, Android ou iPhone) e não se muda a partir da plataforma.
