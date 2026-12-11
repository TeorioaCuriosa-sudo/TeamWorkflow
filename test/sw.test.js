// O service worker (public/sw.js) corre à parte da página; aqui executa-se com um "self" de mentira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sw.js'), 'utf8');
const ORIGIN = 'https://workflow.poderdapoupanca.pt';

function load({ clients = [], badge = true } = {}) {
  const handlers = {};
  const log = { shown: [], opened: [], badge: [], skipped: false, claimed: false, closed: 0 };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: () => { log.skipped = true; },
    registration: { showNotification: async (title, options) => { log.shown.push({ title, options }); } },
    navigator: badge ? { setAppBadge: async (n) => { log.badge.push(n); }, clearAppBadge: async () => { log.badge.push(0); } } : {},
    clients: {
      claim: async () => { log.claimed = true; },
      matchAll: async () => clients,
      openWindow: async (url) => { log.opened.push(url); },
    },
  };
  vm.runInNewContext(SRC, { self, URL, Promise, JSON, Boolean, console });
  const fire = async (name, event) => {
    let pending = Promise.resolve();
    handlers[name]({ ...event, waitUntil: (p) => { pending = p; } });
    await pending;
  };
  return { handlers, log, fire };
}

const pushEvent = (payload) => ({ data: { json: () => payload, text: () => JSON.stringify(payload) } });

test('sw: instala-se e assume o controlo logo', async () => {
  const sw = load();
  await sw.fire('install', {});
  await sw.fire('activate', {});
  assert.equal(sw.log.skipped, true);
  assert.equal(sw.log.claimed, true);
});

test('sw: mostra a notificação com título, texto, ícones, etiqueta e ligação', async () => {
  const sw = load();
  await sw.fire('push', pushEvent({ title: 'Pedido de tarefa', body: 'A Ana pediu-te “Rever o site”.', url: '/#task/7', tag: 'task-7', badge: 3 }));
  assert.equal(sw.log.shown.length, 1);
  const { title, options } = sw.log.shown[0];
  assert.equal(title, 'Pedido de tarefa');
  assert.equal(options.body, 'A Ana pediu-te “Rever o site”.');
  assert.equal(options.tag, 'task-7');
  assert.equal(options.renotify, true);
  assert.equal(options.icon, '/icon-192.png');
  assert.equal(options.badge, '/badge-96.png');
  assert.deepEqual({ ...options.data }, { url: '/#task/7' });
  assert.deepEqual(sw.log.badge, [3]);
});

test('sw: sem etiqueta não "renova"; contador a zero limpa o número do ícone', async () => {
  const sw = load();
  await sw.fire('push', pushEvent({ title: 'Teoria Workflow', body: 'x', badge: 0 }));
  assert.equal(sw.log.shown[0].options.renotify, false);
  assert.deepEqual(sw.log.badge, [0]);
});

test('sw: sem suporte para o número no ícone, a notificação aparece na mesma', async () => {
  const sw = load({ badge: false });
  await sw.fire('push', pushEvent({ title: 'A', body: 'b', badge: 5 }));
  assert.equal(sw.log.shown.length, 1);
});

test('sw: mensagem sem JSON válido ainda mostra algo', async () => {
  const sw = load();
  await sw.fire('push', { data: { json: () => { throw new Error('não é JSON'); }, text: () => 'texto simples' } });
  assert.equal(sw.log.shown[0].title, 'Teoria Workflow');
  assert.equal(sw.log.shown[0].options.body, 'texto simples');
  await sw.fire('push', {});
  assert.equal(sw.log.shown[1].title, 'Teoria Workflow');
});

test('sw: tocar com a plataforma aberta leva-a para a ligação e põe-na à frente', async () => {
  const c = { url: `${ORIGIN}/#workflow`, posted: [], focused: 0, postMessage(m) { this.posted.push(m); }, async focus() { this.focused += 1; } };
  const other = { url: 'https://outro.pt/', postMessage() { throw new Error('não devia receber'); }, async focus() { throw new Error('não devia receber'); } };
  const sw = load({ clients: [other, c] });
  let closed = false;
  await sw.fire('notificationclick', { notification: { data: { url: '/#chat/3' }, close: () => { closed = true; } } });
  assert.equal(closed, true);
  assert.deepEqual(JSON.parse(JSON.stringify(c.posted)), [{ type: 'navigate', url: `${ORIGIN}/#chat/3` }]);
  assert.equal(c.focused, 1);
  assert.deepEqual(sw.log.opened, []);
});

test('sw: tocar com a plataforma fechada abre-a na ligação certa', async () => {
  const sw = load();
  await sw.fire('notificationclick', { notification: { data: { url: '/#meeting/9' }, close() {} } });
  assert.deepEqual(sw.log.opened, [`${ORIGIN}/#meeting/9`]);
});

test('sw: nunca abre endereços de outros sites', async () => {
  const sw = load();
  await sw.fire('notificationclick', { notification: { data: { url: 'https://evil.example/phish' }, close() {} } });
  assert.deepEqual(sw.log.opened, [`${ORIGIN}/`]);
  const sw2 = load();
  await sw2.fire('notificationclick', { notification: { close() {} } });
  assert.deepEqual(sw2.log.opened, [`${ORIGIN}/`]);
});
