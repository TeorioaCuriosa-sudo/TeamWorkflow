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
| Pasta do repositório (passo 9) | `teoria-workflow-repo` | `teoria-workflow-dev-repo` |
| Ramo do GitHub | `main` | `dev` |
| Modelo do `.env` | `env.cpanel.exemplo` | `env.cpanel-dev.exemplo` |
| Emails | opcionais (passo 7) | nunca (para não avisar colegas por engano) |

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

Carrega em **Create** e depois em **Run NPM Install** (instala só o nodemailer, o envio de emails).

## 5. Definições

Na pasta da aplicação, renomeia o modelo do `.env` (o `env.cpanel.exemplo`, ou o `env.cpanel-dev.exemplo` no desenvolvimento) para `.env` (ativa "Mostrar ficheiros ocultos") e edita-o: `APP_URL`, `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` e `DATA_DIR`. O `DATA_DIR` é o caminho completo da pasta dos dados, normalmente `/home/O_TEU_UTILIZADOR/teoria-workflow-dados` (`…-dev-dados` no desenvolvimento). Nunca apontes os dois ambientes para a mesma pasta de dados.

## 6. Arrancar e entrar

Volta a **Setup Node.js App** e carrega em **Restart**. Abre o endereço (`https://workflow.teudominio.pt`) e entra com o `ADMIN_EMAIL` e a palavra-passe que puseste no `.env`. Muda-a logo no teu perfil (clica na tua foto, **Mudar palavra-passe**) e depois apaga a linha `ADMIN_PASSWORD` do `.env`: a que lá está fica escrita em texto simples. Para ver se está viva, abre `/healthz` no mesmo endereço (deve mostrar `{"ok":true}`).

Teste da parte "em direto": abre a plataforma em dois browsers com contas diferentes e escreve no chat de um; a mensagem tem de aparecer no outro sem recarregar. (No desenvolvimento começas só com a tua conta de administrador: cria uma segunda conta de teste nas Definições.)

## 7. Emails (só na produção, opcional)

1. No cPanel, **Email Accounts → Create**: por exemplo `workflow@teudominio.pt`, com uma palavra-passe forte.
2. Na mesma lista, **Connect Devices** mostra o servidor de saída. Costuma ser `mail.teudominio.pt`, porta 465 com SSL.
3. Tira o `#` das linhas SMTP no `.env` e preenche `SMTP_HOST`, `SMTP_PORT=465`, `SMTP_SECURE=1`, `SMTP_USER` (o endereço completo), `SMTP_PASS` e `MAIL_FROM`.
4. **Restart**, e em **Definições → Email e dados** (como administrador) usa **Enviar email de teste para mim**. Se falhar, a mensagem de erro do servidor de email aparece ali.

O ambiente de desenvolvimento fica sem SMTP de propósito: sem `SMTP_HOST` a plataforma funciona na mesma, os avisos ficam só dentro dela, e ninguém recebe emails de testes.

## 8. Cópias de segurança

Tudo o que interessa está na pasta dos dados: a base de dados, uma cópia completa por dia (`backups`, as últimas 30) e os ficheiros anexados (`uploads`). Como está na tua pasta pessoal, as cópias automáticas do alojamento (JetBackup, no cPanel) apanham-na; confirma lá que está ligado e com que frequência. As cópias diárias contêm as mensagens privadas e as palavras-passe cifradas: trata-as com o mesmo cuidado que a base de dados. Além disso, o administrador pode descarregar a cópia em JSON nas Definições (essa não leva as mensagens privadas nem os ficheiros). A prioridade é a produção; o desenvolvimento só tem dados de teste.

## 9. Atualizar pelo GitHub (recomendado)

Depois de os dois ambientes estarem a funcionar com o `.zip`, as atualizações seguintes passam a vir do teu repositório do GitHub. O repositório leva um ficheiro `.cpanel.yml` que diz ao cPanel o que copiar para a pasta da aplicação (só o necessário: não toca no `.env`, em `node_modules` nem nos dados) e que reinicia a aplicação no fim. A pasta `public`, com a interface já compilada, tem de estar no repositório (está). O mesmo `.cpanel.yml` serve os dois ambientes: a pasta da aplicação deduz-se do nome da pasta do repositório no cPanel (o nome, sem o `-repo` do fim), por isso os nomes da tabela do passo 1 têm de ser exatamente esses. Se o nome não bater certo, a publicação pára sem apagar nada.

Preparação, uma só vez:

1. Confirma que no cPanel existem **Git Version Control** (secção Files) e **Terminal** (secção Advanced). Se faltar o primeiro, usa o `.zip` (passo 10).
2. Se o repositório é público, salta para o ponto 4. Se é privado, abre o **Terminal** do cPanel e cria uma chave só para este fim: `ssh-keygen -t rsa -b 4096 -f ~/.ssh/github_deploy -N "" -C "cpanel"`. Depois diz ao SSH para a usar com o GitHub: `printf "Host github.com\n  IdentityFile ~/.ssh/github_deploy\n" >> ~/.ssh/config` e `chmod 600 ~/.ssh/config`.
3. No GitHub, abre o repositório, **Settings → Deploy keys → Add deploy key**, cola o conteúdo de `~/.ssh/github_deploy.pub` (mostra-o com `cat ~/.ssh/github_deploy.pub`) e deixa **Allow write access** desligado. Para testar, corre `ssh -T git@github.com`: deve responder que a autenticação foi feita com sucesso (sem acesso a shell, o que é normal).
4. Cria o ramo `dev` uma vez, no teu computador: `git switch -c dev` e `git push -u origin dev`. O ramo `main` é a produção.
5. Em **Git Version Control → Create**, deixa **Clone a Repository** ligado, cola o endereço do repositório (o SSH, `git@github.com:UTILIZADOR/REPOSITORIO.git`, se for privado), escolhe como pasta `teoria-workflow-repo` (fora de `public_html`) e carrega em **Create**. Repete para o desenvolvimento, com a pasta `teoria-workflow-dev-repo`.
6. No repositório do desenvolvimento, abre **Manage**, escolhe `dev` em **Checked-Out Branch** e carrega em **Update**. O da produção fica em `main`.

O dia a dia:

1. Trabalhas e fazes commit no ramo `dev`, e push (o commit e o push são teus; eu deixo a pasta do projeto com a interface compilada).
2. No cPanel, no repositório do **desenvolvimento**: **Manage → Pull or Deploy → Update from Remote** e depois **Deploy HEAD Commit**. A aplicação reinicia sozinha. Experimentas em `workflow-dev.teudominio.pt`.
3. Quando está bem, passas para a produção: `git switch main`, `git merge dev`, `git push`, e `git switch dev` para voltar a trabalhar.
4. No cPanel, no repositório da **produção**: **Update from Remote** e **Deploy HEAD Commit**. Pronto, a equipa já tem a versão nova.
5. Só se o `package.json` tiver mudado (eu aviso): em **Setup Node.js App**, em cada ambiente, **Run NPM Install** e **Restart**.

Duas notas. O cPanel não é avisado quando fazes push, por isso o Update from Remote é um passo teu. E não mexas nos ficheiros das pastas dos repositórios dentro do cPanel: se ficarem alteradas, o Deploy recusa-se a correr. Se o Deploy falhar, a página **Manage** mostra a informação da última publicação; diz-me o que aparece.

Uma mudança que precisa de uma nova tabela ou coluna na base de dados aplica-se sozinha ao reiniciar, em cada ambiente com a sua base de dados. Por isso o desenvolvimento serve também para ver a mudança a arrancar sem risco antes de chegar à produção.

## 10. Atualizar com o .zip (alternativa)

Envia o novo `.zip` para a pasta da aplicação, apaga antes a pasta `public` antiga, extrai o `.zip` por cima e em **Setup Node.js App** carrega em **Restart** (e em **Run NPM Install** só se o `package.json` tiver mudado). Não toques no `.env` nem na pasta dos dados.

## Se algo não correr bem

- **Página de erro do cPanel ou "Incomplete response":** em **Setup Node.js App** abre a aplicação e vê o registo de erros (stderr). Um erro de "node:sqlite" quer dizer que a versão do Node é anterior à 22.13.
- **A página abre mas não entra:** confirma que o `APP_URL` tem exatamente o endereço que escreves no browser, com `https`.
- **Esqueceste-te da palavra-passe do administrador:** no **Terminal** do cPanel, dentro da pasta da aplicação (com o ambiente virtual da aplicação ativado, como o botão da aplicação indica), corre `node server.js --set-password o-teu@email.pt nova-palavra-passe`.
- **Mexeste no ambiente errado:** os dois têm o mesmo aspeto. Confirma sempre o endereço na barra do browser antes de criares ou apagares alguma coisa.

## O que convém saber deste tipo de alojamento

O cPanel pode pôr a aplicação a dormir quando ninguém a usa e acordá-la ao primeiro acesso; a manutenção diária e a renovação do mês correm no arranque, por isso não se perde nada. É um alojamento partilhado, com limites de processos e de memória, e dois ambientes ocupam o dobro: para três pessoas chega bem, mas se as atualizações em direto falharem muitas vezes, ou os acessos ficarem lentos, o passo seguinte é um VPS ou o servidor de casa (o guia do Docker está no README).
