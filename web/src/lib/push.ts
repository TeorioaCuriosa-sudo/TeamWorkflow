// Notificações push deste dispositivo: ver se são possíveis, ativar, desativar e manter a subscrição em dia.
// O servidor só guarda o endereço do serviço de push do browser; cada dispositivo ativa-se a si próprio.

import { CLIENT_ID, get, post } from '../api/client';

const FLAG = 'tw.push';

export type PushState =
  | { kind: 'loading' }
  /** O browser não sabe fazer notificações push. */
  | { kind: 'unsupported' }
  /** iPhone e iPad: só funciona com a plataforma no ecrã principal. */
  | { kind: 'install' }
  /** O servidor não tem o pacote de push instalado. */
  | { kind: 'server-off' }
  /** A pessoa bloqueou as notificações no browser. */
  | { kind: 'denied' }
  | { kind: 'off'; publicKey: string }
  | { kind: 'on'; publicKey: string };

interface PushConfig { supported: boolean; public_key: string | null; devices: number }

const store = {
  get: () => { try { return localStorage.getItem(FLAG) === '1'; } catch { return false; } },
  set: (on: boolean) => { try { if (on) localStorage.setItem(FLAG, '1'); else localStorage.removeItem(FLAG); } catch { /* sem armazenamento */ } },
};

/** Este dispositivo tem as notificações do sistema ativas? */
export const pushEnabledHere = (): boolean => store.get();

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const hasPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, publicKey: string): boolean {
  const have = sub.options.applicationServerKey;
  if (!have) return false;
  const a = new Uint8Array(have);
  const b = keyBytes(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return navigator.serviceWorker.ready;
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

/** Em que estado está este dispositivo. */
export async function getPushState(): Promise<PushState> {
  if (isIos() && !isStandalone()) return { kind: 'install' };
  if (!hasPush()) return { kind: 'unsupported' };
  const cfg = await get<PushConfig>('/api/push/config');
  if (!cfg.supported || !cfg.public_key) return { kind: 'server-off' };
  if (Notification.permission === 'denied') return { kind: 'denied' };
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  const on = Boolean(sub) && sameKey(sub!, cfg.public_key) && store.get() && Notification.permission === 'granted';
  return on ? { kind: 'on', publicKey: cfg.public_key } : { kind: 'off', publicKey: cfg.public_key };
}

/** Tem de ser chamada a partir de um toque (o browser só deixa pedir a permissão assim). */
export async function enablePush(publicKey: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('As notificações não foram permitidas. Podes mudar isso nas definições do browser ou do telemóvel.');
  }
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, publicKey)) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await post('/api/push/subscribe', sub.toJSON());
  store.set(true);
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  store.set(false);
}

export const sendTestPush = () => post('/api/push/test', {});

/** Ao entrar: se este dispositivo já estava ativo, confirma ao servidor (renova a subscrição, se for preciso). */
export async function syncPush(): Promise<void> {
  if (!store.get() || !hasPush() || (isIos() && !isStandalone())) return;
  try {
    if (Notification.permission !== 'granted') { store.set(false); return; }
    const cfg = await get<PushConfig>('/api/push/config');
    if (!cfg.supported || !cfg.public_key) return;
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, cfg.public_key)) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.public_key) });
    await post('/api/push/subscribe', sub.toJSON());
  } catch { /* tenta outra vez da próxima vez que a plataforma abrir */ }
}

/** Ao terminar a sessão: este dispositivo deixa de receber avisos da pessoa que saiu (quem entrar a seguir ativa os seus). */
export async function releasePush(): Promise<void> {
  if (!store.get()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await post('/api/push/unsubscribe', { endpoint: sub.endpoint });
  } catch { /* o servidor limpa-o quando o dispositivo deixar de existir */ }
  store.set(false);
}

/** Diz ao servidor se esta página está à vista; quem está a ver a plataforma não recebe notificações push. */
export function reportVisible(visible: boolean): void {
  try {
    void fetch('/api/presence', {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_ID },
      body: JSON.stringify({ visible }),
    }).catch(() => {});
  } catch { /* sem rede */ }
}

/** O número no ícone da aplicação (quando o sistema o permite). */
export function setBadge(count: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (count > 0) void nav.setAppBadge?.(count)?.catch(() => {});
    else void nav.clearAppBadge?.()?.catch(() => {});
  } catch { /* sem suporte */ }
}
