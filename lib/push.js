// Notificações push (Web Push): iPhone (com a plataforma no ecrã principal), Android e computador.
// O pacote "web-push" só é carregado quando é preciso, por isso a aplicação arranca e funciona sem ele
// (as notificações push ficam desligadas até o "npm install" o instalar, tal como o nodemailer nos emails).

import { bad } from './validate.js';

/** Só aceitamos subscrições dos serviços de push dos browsers, para ninguém usar o servidor para pedidos a endereços internos. */
export const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge, Brave, Opera, Samsung Internet e outros com base Chromium
  /(^|\.)push\.apple\.com$/, // Safari e web apps do iPhone
  /(^|\.)push\.services\.mozilla\.com$/, // Firefox
  /(^|\.)notify\.windows\.com$/, // Edge no Windows
];

const MAX_DEVICES = 10;
const LOOKING_MS = 60_000;

const b64url = /^[A-Za-z0-9_-]+$/;

export function validEndpoint(value, hosts = PUSH_HOSTS) {
  if (typeof value !== 'string' || value.length > 1000) return false;
  let u;
  try { u = new URL(value); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.some((re) => re.test(u.hostname));
}

function checkKey(value, label, bytes, first = null) {
  if (typeof value !== 'string' || !b64url.test(value) || value.length > 200) throw bad(`Chave inválida (${label}).`);
  const buf = Buffer.from(value, 'base64url');
  if (buf.length !== bytes || (first !== null && buf[0] !== first)) throw bad(`Chave inválida (${label}).`);
}

/** Quem tem a plataforma à vista neste momento. Os separadores avisam de 25 em 25 segundos enquanto estão visíveis. */
export function createLooking(now = () => Date.now()) {
  const seen = new Map(); // memberId -> Map(clientId -> expira)
  return {
    report(memberId, clientId, visible) {
      const key = clientId || 'x';
      let m = seen.get(memberId);
      if (!visible) { m?.delete(key); if (m && !m.size) seen.delete(memberId); return; }
      if (!m) { m = new Map(); seen.set(memberId, m); }
      m.set(key, now() + LOOKING_MS);
    },
    isLooking(memberId) {
      const m = seen.get(memberId);
      if (!m) return false;
      const t = now();
      for (const [k, exp] of m) if (exp <= t) m.delete(k);
      if (!m.size) { seen.delete(memberId); return false; }
      return true;
    },
  };
}

const PREF = { approvals: 'push_approvals', updates: 'push_updates', meetings: 'push_meetings', dm: 'push_dm', chat: 'push_chat' };

/**
 * `loader` e `badgeFor` existem para os testes e para o servidor: o primeiro devolve o pacote web-push,
 * o segundo diz quantos avisos por ler a pessoa tem (número no ícone da aplicação).
 */
export function createPush(db, env = {}, { appUrl = '', loader, badgeFor, log = console, hosts = PUSH_HOSTS, timeoutMs = 10_000 } = {}) {
  let lib; // undefined: ainda não tentámos; null: não está instalado
  async function load() {
    if (lib !== undefined) return lib;
    try { lib = loader ? await loader() : (await import('web-push')).default; } catch { lib = null; }
    return lib;
  }

  const subject = env.VAPID_SUBJECT || (appUrl.startsWith('https://') ? appUrl : 'mailto:workflow@localhost.invalid');
  let keys = null;

  /** As chaves identificam este servidor perante o Chrome, o Safari e o Firefox. Geram-se uma vez e ficam na base de dados. */
  async function vapid() {
    if (keys) return keys;
    if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return (keys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY });
    const read = () => {
      const rows = db.prepare(`SELECT key, value FROM meta WHERE key IN ('vapid_public', 'vapid_private')`).all();
      const o = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      return o.vapid_public && o.vapid_private ? { publicKey: o.vapid_public, privateKey: o.vapid_private } : null;
    };
    keys = read();
    if (keys) return keys;
    const wp = await load();
    if (!wp) return null;
    const fresh = wp.generateVAPIDKeys();
    const put = db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)');
    put.run('vapid_public', fresh.publicKey);
    put.run('vapid_private', fresh.privateKey);
    keys = read();
    return keys;
  }

  const countDevices = (memberId) => db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE member_id = ?').get(memberId).n;

  return {
    /** O que a interface precisa para mostrar o botão de ativar. */
    async config(memberId) {
      const wp = await load();
      const k = wp ? await vapid() : null;
      return { supported: Boolean(wp && k), public_key: k?.publicKey ?? null, devices: countDevices(memberId) };
    },

    subscribe(memberId, input, { userAgent = '', nowIso }) {
      if (!validEndpoint(input?.endpoint, hosts)) throw bad('Este dispositivo não é suportado para notificações.');
      checkKey(input.keys?.p256dh, 'p256dh', 65, 4);
      checkKey(input.keys?.auth, 'auth', 16);
      const ua = String(userAgent || '').slice(0, 200);
      // O mesmo dispositivo pode passar de uma pessoa para outra (quem entrar a seguir fica com ele).
      db.prepare(
        `INSERT INTO push_subscriptions (member_id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
      ).run(memberId, input.endpoint, input.keys.p256dh, input.keys.auth, ua, nowIso);
      // No máximo MAX_DEVICES por pessoa: os mais antigos saem.
      db.prepare(
        `DELETE FROM push_subscriptions WHERE member_id = ? AND id NOT IN
         (SELECT id FROM push_subscriptions WHERE member_id = ? ORDER BY id DESC LIMIT ?)`,
      ).run(memberId, memberId, MAX_DEVICES);
      return { devices: countDevices(memberId) };
    },

    unsubscribe(memberId, endpoint) {
      if (typeof endpoint === 'string') db.prepare('DELETE FROM push_subscriptions WHERE member_id = ? AND endpoint = ?').run(memberId, endpoint);
      return { devices: countDevices(memberId) };
    },

    removeMember(memberId) {
      db.prepare('DELETE FROM push_subscriptions WHERE member_id = ?').run(memberId);
    },

    /**
     * Envia os avisos em fila. Cada item: { kind: 'approvals'|'updates'|'meetings'|'dm'|'chat', to: [ids], title, body, url, tag, always? }.
     * Respeita o que cada pessoa quer receber e não incomoda quem tem a plataforma à vista (isLooking), exceto os itens com `always` (lembretes).
     * `force` (o botão de teste) ignora as duas coisas. Nunca lança: um aviso que falha não pode estragar nada.
     */
    async dispatch(items, { isLooking = () => false, force = false } = {}) {
      const out = { sent: 0, removed: 0, failed: 0 };
      try {
        if (!items.length) return out;
        const ids = [...new Set(items.flatMap((i) => i.to))];
        if (!ids.length) return out;
        const rows = db
          .prepare(`SELECT id, removed_at, push_approvals, push_updates, push_meetings, push_dm, push_chat FROM members WHERE id IN (${ids.map(() => '?').join(',')})`)
          .all(...ids);
        const prefs = new Map(rows.map((r) => [r.id, r]));

        // Primeiro vê-se a quem enviar (quase sempre ninguém, e aí nem chegamos a carregar o pacote).
        const jobs = [];
        for (const item of items) {
          for (const id of item.to) {
            const m = prefs.get(id);
            if (!m || m.removed_at) continue;
            if (!force && (!m[PREF[item.kind]] || (!item.always && isLooking(id)))) continue;
            const subs = db.prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE member_id = ?').all(id);
            if (!subs.length) continue;
            const payload = JSON.stringify({
              title: item.title, body: item.body, url: item.url || '/', tag: item.tag || undefined, kind: item.kind,
              badge: badgeFor ? badgeFor(id) : undefined,
            });
            const options = { TTL: item.kind === 'chat' ? 3600 : 12 * 3600, urgency: item.kind === 'chat' ? 'low' : 'normal', timeout: timeoutMs };
            for (const s of subs) jobs.push({ s, payload, options });
          }
        }
        if (!jobs.length) return out;

        const wp = await load();
        const k = wp ? await vapid() : null;
        if (!wp || !k) return out;
        const vapidDetails = { subject, publicKey: k.publicKey, privateKey: k.privateKey };

        await Promise.all(jobs.map(async ({ s, payload, options }) => {
          try {
            await wp.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { ...options, vapidDetails });
            out.sent += 1;
          } catch (err) {
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(s.id); // o dispositivo já não existe
              out.removed += 1;
            } else {
              out.failed += 1;
              log.warn(`Push falhou (${err?.statusCode ?? 'sem resposta'}): ${err?.body || err?.message || err}`);
            }
          }
        }));
      } catch (err) {
        out.failed += 1;
        log.warn(`Push falhou: ${err?.message || err}`);
      }
      return out;
    },
  };
}
