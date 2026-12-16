// Notificações push: subscrições, preferências, quem está a ver a plataforma, mensagens privadas, chat e envio real (sem rede).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { setup } from './helpers.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS } from '../lib/db.js';
import { createPush, createLooking, validEndpoint } from '../lib/push.js';

const CREW = [
  { name: 'Ana', email: 'ana@teoria.pt' },
  { name: 'Bruno', email: 'bruno@teoria.pt' },
  { name: 'Carla', email: 'carla@teoria.pt' },
];

/** Um pacote web-push de mentira: regista o que seria enviado. `fail` diz que código devolver para cada endereço. */
function fakeLib() {
  const lib = {
    sent: [],
    fail: {},
    generateVAPIDKeys: () => ({ publicKey: 'chave-publica-teste', privateKey: 'chave-privada-teste' }),
    async sendNotification(sub, payload, options) {
      if (lib.fail[sub.endpoint]) throw Object.assign(new Error('falhou'), { statusCode: lib.fail[sub.endpoint] });
      lib.sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), options });
    },
  };
  return lib;
}

/** Chaves de um dispositivo verdadeiro (o que o browser envia ao subscrever). */
function deviceKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { ecdh, p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
}
const sub = (n = 1, keys = deviceKeys()) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/dispositivo-${n}`, keys: { p256dh: keys.p256dh, auth: keys.auth } });

async function team(lib = fakeLib(), opts = {}) {
  const t = await setup({ people: CREW, pushLoader: async () => lib, ...opts });
  t.lib = lib;
  t.sub = async (who, n = 1) => (await t.users[who].call('POST', '/api/push/subscribe', sub(n))).data;
  t.idle = () => t.app.flushMail();
  return t;
}

test('endereços: só os serviços de push dos browsers', () => {
  assert.ok(validEndpoint('https://fcm.googleapis.com/fcm/send/abc'));
  assert.ok(validEndpoint('https://web.push.apple.com/QGx'));
  assert.ok(validEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'));
  assert.ok(validEndpoint('https://wns2-par02p.notify.windows.com/w/?token=abc'));
  for (const bad of [
    'http://fcm.googleapis.com/fcm/send/abc', 'https://localhost/x', 'https://127.0.0.1/x', 'https://192.168.1.1/x',
    'https://fcm.googleapis.com.evil.pt/x', 'https://evilpush.apple.com.evil.pt/x', 'https://user:pass@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x', 'ftp://fcm.googleapis.com/x', '', null, 42,
  ]) assert.equal(validEndpoint(bad), false, String(bad));
});

test('chaves VAPID: geram-se uma vez, ficam na base de dados e não mudam', async () => {
  const t = await team();
  const first = (await t.users.Ana.call('GET', '/api/push/config')).data;
  assert.deepEqual(first, { supported: true, public_key: 'chave-publica-teste', devices: 0 });
  const rows = t.app.db.prepare(`SELECT key, value FROM meta WHERE key LIKE 'vapid_%' ORDER BY key`).all();
  assert.deepEqual(rows.map((r) => r.key), ['vapid_private', 'vapid_public']);
  const again = (await t.users.Bruno.call('GET', '/api/push/config')).data;
  assert.equal(again.public_key, first.public_key);
});

test('chaves VAPID definidas no .env têm prioridade', async () => {
  const t = await team(fakeLib(), { env: { VAPID_PUBLIC_KEY: 'do-env-pub', VAPID_PRIVATE_KEY: 'do-env-priv' } });
  assert.equal((await t.users.Ana.call('GET', '/api/push/config')).data.public_key, 'do-env-pub');
  assert.equal(t.app.db.prepare(`SELECT COUNT(*) AS n FROM meta WHERE key LIKE 'vapid_%'`).get().n, 0);
});

test('sem o pacote web-push instalado, a plataforma funciona e diz que não há push', async () => {
  const t = await setup({ people: CREW, pushLoader: async () => { throw new Error('Cannot find package'); } });
  assert.deepEqual((await t.users.Ana.call('GET', '/api/push/config')).data, { supported: false, public_key: null, devices: 0 });
  // Escrever no chat e criar tarefas continua a funcionar.
  assert.equal((await t.users.Bruno.call('POST', '/api/chat', { text: 'olá' })).status, 201);
  const task = await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Rever' });
  assert.equal(task.status, 201);
});

test('subscrever: valida o endereço e as chaves, e não duplica', async () => {
  const t = await team();
  const call = (who, body) => t.users[who].call('POST', '/api/push/subscribe', body);
  const good = sub(1);
  assert.equal((await call('Ana', { ...good, endpoint: 'https://localhost/x' })).status, 400);
  assert.equal((await call('Ana', { ...good, endpoint: 'http://fcm.googleapis.com/x' })).status, 400);
  assert.equal((await call('Ana', { endpoint: good.endpoint })).status, 400);
  assert.equal((await call('Ana', { endpoint: good.endpoint, keys: { p256dh: 'curta', auth: good.keys.auth } })).status, 400);
  assert.equal((await call('Ana', { endpoint: good.endpoint, keys: { p256dh: good.keys.p256dh, auth: 'curta' } })).status, 400);
  assert.equal((await call('Ana', { endpoint: good.endpoint, keys: { p256dh: Buffer.alloc(65, 1).toString('base64url'), auth: good.keys.auth } })).status, 400);

  assert.deepEqual((await call('Ana', good)).data, { devices: 1 });
  assert.deepEqual((await call('Ana', good)).data, { devices: 1 }, 'o mesmo dispositivo não conta duas vezes');
  assert.deepEqual((await call('Ana', sub(2))).data, { devices: 2 });
  assert.equal((await t.anon().call('POST', '/api/push/subscribe', good)).status, 401);
});

test('um dispositivo passa para quem entrar a seguir, e há um limite por pessoa', async () => {
  const t = await team();
  await t.sub('Ana', 1);
  assert.deepEqual((await t.users.Bruno.call('POST', '/api/push/subscribe', sub(1))).data, { devices: 1 });
  assert.equal((await t.users.Ana.call('GET', '/api/push/config')).data.devices, 0);
  for (let n = 10; n < 25; n += 1) await t.sub('Carla', n);
  assert.equal((await t.users.Carla.call('GET', '/api/push/config')).data.devices, 10);
});

test('desativar: remove só o dispositivo da própria pessoa', async () => {
  const t = await team();
  await t.sub('Ana', 1);
  await t.sub('Ana', 2);
  assert.deepEqual((await t.users.Bruno.call('POST', '/api/push/unsubscribe', { endpoint: sub(1).endpoint })).data, { devices: 0 });
  assert.equal((await t.users.Ana.call('GET', '/api/push/config')).data.devices, 2, 'outra pessoa não remove dispositivos alheios');
  assert.deepEqual((await t.users.Ana.call('POST', '/api/push/unsubscribe', { endpoint: sub(1).endpoint })).data, { devices: 1 });
});

test('tarefa atribuída: chega como atualização, com texto, ligação e contador', async () => {
  const t = await team();
  await t.sub('Ana');
  const created = await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Rever o site' });
  await t.idle();
  assert.equal(t.lib.sent.length, 1);
  const m = t.lib.sent[0];
  assert.equal(m.endpoint, sub(1).endpoint);
  assert.equal(m.payload.title, 'Tarefa');
  assert.match(m.payload.body, /Rever o site/);
  assert.equal(m.payload.url, `/#task/${created.data.id}`);
  assert.equal(m.payload.tag, `task-${created.data.id}`);
  assert.equal(m.payload.kind, 'updates');
  assert.equal(m.payload.badge, 1);
  assert.equal(m.options.vapidDetails.subject, 'https://workflow.teoria.pt');
  assert.equal(m.options.vapidDetails.publicKey, 'chave-publica-teste');
  assert.ok(m.options.TTL > 0);
});

test('quem faz a ação não recebe push, e quem não ativou nada também não', async () => {
  const t = await team();
  await t.sub('Ana');
  await t.users.Ana.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Minha' });
  await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Bruno, title: 'Do Bruno' });
  await t.idle();
  assert.equal(t.lib.sent.length, 0);
});

test('preferências: atualizações e pedidos desligam-se à parte', async () => {
  const t = await team();
  await t.sub('Ana');
  const me = (await t.users.Ana.call('GET', '/api/state')).data.me;
  assert.deepEqual([me.push_approvals, me.push_updates, me.push_dm, me.push_chat], [true, true, true, false]);

  await t.users.Ana.call('PATCH', '/api/me', { name: 'Ana', push_updates: false });
  await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Atribuída' });
  await t.idle();
  assert.equal(t.lib.sent.length, 0, 'atualizações desligadas');

  // Um colega pede-lhe uma tarefa: conta como "aprovações e pedidos".
  await t.users.Bruno.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Pedido do Bruno' });
  await t.idle();
  assert.equal(t.lib.sent.length, 1);
  assert.equal(t.lib.sent[0].payload.kind, 'approvals');
  assert.equal(t.lib.sent[0].payload.title, 'Pedido de tarefa');

  await t.users.Ana.call('PATCH', '/api/me', { name: 'Ana', push_approvals: false });
  await t.users.Bruno.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Outro pedido' });
  await t.idle();
  assert.equal(t.lib.sent.length, 1, 'pedidos desligados');
});

test('pedido de aprovação chega a quem aprova', async () => {
  const t = await team();
  await t.sub('Bruno');
  const created = await t.users.Ana.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Para aprovar' });
  const r = await t.users.Ana.call('POST', `/api/tasks/${created.data.id}/approval`, { approver_id: t.ids.Bruno, note: 'Podes ver?' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  await t.idle();
  const got = t.lib.sent.filter((s) => s.payload.kind === 'approvals');
  assert.equal(got.length, 1);
  assert.match(got[0].payload.title, /aprovação/i);
});

test('quem tem a plataforma à vista não recebe push; ao deixar de ver, volta a receber', async () => {
  const t = await team();
  await t.sub('Ana');
  const task = (title) => t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title });

  await t.users.Ana.call('POST', '/api/presence', { visible: true }, { 'X-Client-Id': 'separador-1' });
  await task('A');
  await t.idle();
  assert.equal(t.lib.sent.length, 0, 'está a ver');

  await t.users.Ana.call('POST', '/api/presence', { visible: false }, { 'X-Client-Id': 'separador-1' });
  await task('B');
  await t.idle();
  assert.equal(t.lib.sent.length, 1, 'deixou de ver');

  // Se o separador deixar de avisar (telemóvel bloqueado, browser fechado), passado um minuto volta a receber.
  await t.users.Ana.call('POST', '/api/presence', { visible: true }, { 'X-Client-Id': 'separador-1' });
  await task('C');
  await t.idle();
  assert.equal(t.lib.sent.length, 1);
  t.setNow('2026-10-15T10:01:30Z');
  await task('D');
  await t.idle();
  assert.equal(t.lib.sent.length, 2, 'o aviso de presença expirou');
});

test('presença: com dois separadores, basta um estar à vista', () => {
  let now = 1000;
  const l = createLooking(() => now);
  l.report(7, 'a', true);
  l.report(7, 'b', true);
  l.report(7, 'a', false);
  assert.equal(l.isLooking(7), true);
  l.report(7, 'b', false);
  assert.equal(l.isLooking(7), false);
  l.report(7, 'a', true);
  now += 61_000;
  assert.equal(l.isLooking(7), false);
  assert.equal(l.isLooking(99), false);
});

test('mensagem privada: avisa só quem recebe, sem o texto', async () => {
  const t = await team();
  await t.sub('Ana', 1);
  await t.sub('Bruno', 2);
  const sent = await t.users.Bruno.call('POST', `/api/dm/${t.ids.Ana}`, { text: 'segredo: a palavra-passe do wifi' });
  assert.equal(sent.status, 201);
  await t.idle();
  assert.equal(t.lib.sent.length, 1);
  const m = t.lib.sent[0];
  assert.equal(m.endpoint, sub(1).endpoint);
  assert.equal(m.payload.title, 'Bruno');
  assert.equal(m.payload.kind, 'dm');
  assert.equal(m.payload.url, `/#chat/${t.ids.Bruno}`);
  assert.ok(!JSON.stringify(m.payload).includes('segredo'), 'o texto não vai na notificação');
  assert.equal(m.payload.badge, 1);

  await t.users.Ana.call('PATCH', '/api/me', { name: 'Ana', push_dm: false });
  await t.users.Bruno.call('POST', `/api/dm/${t.ids.Ana}`, { text: 'outra' });
  await t.idle();
  assert.equal(t.lib.sent.length, 1, 'mensagens privadas desligadas');
});

test('chat da equipa: desligado por defeito, sem texto, e não avisa quem escreve', async () => {
  const t = await team();
  await t.sub('Ana', 1);
  await t.sub('Bruno', 2);
  await t.users.Bruno.call('POST', '/api/chat', { text: 'bom dia a todos' });
  await t.idle();
  assert.equal(t.lib.sent.length, 0, 'por defeito o chat da equipa não avisa');

  await t.users.Ana.call('PATCH', '/api/me', { name: 'Ana', push_chat: true });
  await t.users.Bruno.call('PATCH', '/api/me', { name: 'Bruno', push_chat: true });
  await t.users.Bruno.call('POST', '/api/chat', { text: 'reunião às 15h' });
  await t.idle();
  assert.equal(t.lib.sent.length, 1);
  assert.equal(t.lib.sent[0].endpoint, sub(1).endpoint, 'só a Ana (o Bruno escreveu)');
  assert.equal(t.lib.sent[0].payload.tag, 'chat-team');
  assert.equal(t.lib.sent[0].payload.url, '/#chat');
  assert.ok(!JSON.stringify(t.lib.sent[0].payload).includes('reunião'));
  assert.equal(t.lib.sent[0].options.urgency, 'low');
});

test('teste: ignora as preferências e a presença, e diz se não chegou a ninguém', async () => {
  const t = await team();
  assert.equal((await t.users.Ana.call('POST', '/api/push/test', {})).status, 400, 'sem dispositivo');
  await t.sub('Ana');
  await t.users.Ana.call('PATCH', '/api/me', { name: 'Ana', push_updates: false, push_approvals: false, push_dm: false });
  await t.users.Ana.call('POST', '/api/presence', { visible: true });
  const r = await t.users.Ana.call('POST', '/api/push/test', {});
  assert.equal(r.status, 200);
  assert.equal(r.data.sent, 1);
  assert.equal(t.lib.sent.at(-1).payload.tag, 'test');
});

test('dispositivos que já não existem (404 ou 410) são removidos; outros erros não', async () => {
  const t = await team();
  await t.sub('Ana', 1);
  await t.sub('Ana', 2);
  t.lib.fail[sub(1).endpoint] = 410;
  await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'X' });
  await t.idle();
  assert.equal(t.lib.sent.length, 1);
  assert.equal((await t.users.Ana.call('GET', '/api/push/config')).data.devices, 1);

  t.lib.fail[sub(2).endpoint] = 500;
  await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Y' });
  await t.idle();
  assert.equal((await t.users.Ana.call('GET', '/api/push/config')).data.devices, 1, 'um erro do serviço não apaga o dispositivo');
  assert.equal((await t.users.Ana.call('POST', '/api/push/test', {})).status, 400);
});

test('remover uma pessoa apaga os dispositivos dela', async () => {
  const t = await team();
  await t.sub('Carla');
  const r = await t.admin.call('DELETE', `/api/members/${t.ids.Carla}`, { reassign_to: t.ids.Ana });
  assert.ok([200, 204].includes(r.status), JSON.stringify(r.data));
  assert.equal(t.app.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0);
});

test('um erro no envio de push nunca estraga a ação que o originou', async () => {
  const lib = fakeLib();
  lib.sendNotification = async () => { throw new Error('a rede caiu'); };
  const t = await team(lib);
  await t.sub('Ana');
  const created = await t.admin.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Continua a funcionar' });
  assert.equal(created.status, 201);
  await t.idle();
  assert.equal((await t.admin.call('GET', '/api/state')).status, 200);
});

test('base de dados nova tem o esquema atual e as colunas dos avisos push', async () => {
  const db = openDb(':memory:');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  const cols = db.prepare(`PRAGMA table_info(members)`).all().map((c) => c.name);
  for (const c of ['push_approvals', 'push_updates', 'push_dm', 'push_chat']) assert.ok(cols.includes(c), c);
  assert.ok(db.prepare(`SELECT name FROM sqlite_master WHERE name = 'push_subscriptions'`).get());
  db.close();
});

test('uma base de dados real do esquema 6 sobe para o atual e mantém as pessoas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-v6-'));
  const file = path.join(dir, 'antiga.db');
  const old = new DatabaseSync(file);
  for (let v = 0; v < 6; v += 1) old.exec(MIGRATIONS[v]);
  old.exec('PRAGMA user_version = 6');
  old.prepare(`INSERT INTO members (name, color, active, email, password_hash, created_at) VALUES ('Rita', '#ccc', 1, 'rita@teoria.pt', 'x', 'antes')`).run();
  old.close();

  const db = openDb(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  const rita = db.prepare(`SELECT name, push_approvals, push_updates, push_dm, push_chat FROM members WHERE email = 'rita@teoria.pt'`).get();
  assert.deepEqual({ ...rita }, { name: 'Rita', push_approvals: 1, push_updates: 1, push_dm: 1, push_chat: 0 });
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- com o pacote web-push verdadeiro (sem rede) ----------

test('o pedido que o web-push monta é válido e o dispositivo consegue ler a mensagem', async (ctx) => {
  let real;
  let ece;
  try {
    real = (await import('web-push')).default;
    ece = (await import('http_ece')).default;
  } catch { return ctx.skip('web-push não está instalado'); }

  const db = openDb(':memory:');
  db.prepare(`INSERT INTO members (id, name, color, active, email, password_hash, created_at) VALUES (1, 'Ana', '#ccc', 1, 'a@a.pt', 'x', 'agora')`).run();
  const captured = [];
  const wrapped = {
    generateVAPIDKeys: () => real.generateVAPIDKeys(),
    async sendNotification(subscription, payload, options) {
      captured.push(real.generateRequestDetails(subscription, payload, options));
    },
  };
  const push = createPush(db, {}, { appUrl: 'https://workflow.poderdapoupanca.pt', loader: async () => wrapped, badgeFor: () => 3 });
  const keys = deviceKeys();
  push.subscribe(1, sub(1, keys), { nowIso: 'agora' });
  const out = await push.dispatch([{ kind: 'updates', to: [1], title: 'Tarefa', body: 'A Ana pediu-te uma tarefa', url: '/#task/5', tag: 'task-5' }]);
  assert.equal(out.sent, 1);

  const d = captured[0];
  assert.equal(d.endpoint, sub(1).endpoint);
  assert.equal(d.method, 'POST');
  assert.equal(d.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(d.headers.TTL, 12 * 3600);
  assert.equal(d.headers.Urgency, 'normal');
  assert.match(d.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  const claims = JSON.parse(Buffer.from(d.headers.Authorization.split('t=')[1].split('.')[1], 'base64url').toString());
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.sub, 'https://workflow.poderdapoupanca.pt');
  assert.ok(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 24 * 3600);

  const plain = ece.decrypt(d.body, { version: 'aes128gcm', privateKey: keys.ecdh, authSecret: keys.auth });
  assert.deepEqual(JSON.parse(plain.toString()), {
    title: 'Tarefa', body: 'A Ana pediu-te uma tarefa', url: '/#task/5', tag: 'task-5', kind: 'updates', badge: 3,
  });
  db.close();
});
