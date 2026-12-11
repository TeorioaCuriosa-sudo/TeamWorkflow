// Service worker: só trata das notificações push. Não guarda nada em cache, por isso a plataforma
// nunca mostra uma versão antiga de si própria.

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  var title = data.title || 'Teoria Workflow';
  var options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    tag: data.tag || undefined,
    renotify: Boolean(data.tag), // uma mensagem nova com a mesma etiqueta substitui a anterior e volta a avisar
    data: { url: data.url || '/' },
  };
  var jobs = [self.registration.showNotification(title, options)];
  // Número no ícone da aplicação (iPhone e Android com a plataforma no ecrã principal).
  if (typeof data.badge === 'number' && self.navigator && self.navigator.setAppBadge) {
    jobs.push((data.badge > 0 ? self.navigator.setAppBadge(data.badge) : self.navigator.clearAppBadge()).catch(function () {}));
  }
  event.waitUntil(Promise.all(jobs));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  // Só abre endereços desta plataforma, aconteça o que acontecer com o conteúdo da notificação.
  var target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
  if (target.origin !== self.location.origin) target = new URL('/', self.location.origin);
  target = target.href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i += 1) {
        var c = list[i];
        if (new URL(c.url).origin === self.location.origin) {
          // A página aberta vai para a tarefa, a reunião ou a conversa sem recarregar.
          c.postMessage({ type: 'navigate', url: target });
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});

// Se o browser renovar a subscrição por si, avisa o servidor.
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    (async function () {
      try {
        var key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
        var sub = event.newSubscription || (key ? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) : null);
        if (!sub) return;
        await fetch('/api/push/subscribe', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()),
        });
      } catch (e) { /* a plataforma volta a sincronizar quando for aberta */ }
    })(),
  );
});
