// Registo de atividade das tarefas e notificações. Tudo o que escreve na base de dados acontece
// dentro do pedido; os emails ficam em fila (`fx.mails`) e só são enviados depois de o pedido ter corrido bem.

export function logEvent(db, { task_id, member_id = null, type, text = '', meta = {}, nowIso }) {
  const res = db
    .prepare('INSERT INTO task_events (task_id, member_id, type, text, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(task_id, member_id, type, text, JSON.stringify(meta), nowIso);
  return Number(res.lastInsertRowid);
}

// Que tipo de aviso push é cada notificação: "aprovações e pedidos", "reuniões" ou "atualizações".
const PUSH_KIND = {
  approval: 'approvals', approval_request: 'approvals', approval_result: 'approvals', request: 'approvals',
  meeting: 'meetings', meeting_reminder: 'meetings',
};
const PUSH_TITLE = {
  approval: 'Pedido de aprovação', approval_request: 'Pedido de aprovação', approval_result: 'Aprovação',
  request: 'Pedido de tarefa', assigned: 'Tarefa', status: 'Tarefa', comment: 'Atualização', created: 'Tarefa',
  task: 'Tarefa', template: 'Tarefa', meeting: 'Reunião', meeting_reminder: 'Lembrete de reunião',
};
// Que preferência de email decide cada tipo de email: `mail.kind` 'approval', 'meeting' ou (o resto) 'update'.
const MAIL_PREF = { approval: 'mail_approvals', meeting: 'mail_meetings', update: 'mail_updates' };

/**
 * Efeitos de um pedido. `notify` grava a notificação dentro da app e, se a pessoa quiser,
 * põe um email e uma notificação push em fila. Nunca notifica quem fez a ação.
 *  - `quiet`: só dentro da app (sem push nem email), para avisos que só põem a pessoa a par;
 *  - `urgent`: o push chega mesmo a quem tem a plataforma à vista (lembretes de reuniões).
 */
export function createFx(db, nowIso) {
  const mails = [];
  const pushes = [];
  const recipients = new Set();
  return {
    mails,
    pushes,
    recipients,
    /** Põe uma notificação push em fila (o servidor envia-a depois de o pedido ter corrido bem). */
    push(item) {
      pushes.push(item);
    },
    notify({ to, actor = null, type, text, task_id = null, meeting_id = null, mail = null, quiet = false, urgent = false }) {
      if (!to || to === actor) return;
      const m = db
        .prepare('SELECT id, name, email, removed_at, mail_approvals, mail_updates, mail_meetings FROM members WHERE id = ?')
        .get(to);
      if (!m || m.removed_at) return;
      db.prepare('INSERT INTO notifications (member_id, actor_id, type, text, task_id, meeting_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(to, actor, type, text, task_id, meeting_id, nowIso);
      recipients.add(to);
      if (quiet) return;
      pushes.push({
        kind: PUSH_KIND[type] ?? 'updates',
        to: [to],
        title: PUSH_TITLE[type] ?? 'Teoria Workflow',
        body: text,
        url: task_id ? `/#task/${task_id}` : meeting_id ? `/#meeting/${meeting_id}` : '/',
        tag: task_id ? `task-${task_id}` : meeting_id ? `meeting-${meeting_id}` : undefined,
        ...(urgent ? { always: true } : {}),
      });
      if (mail && m.email && m[MAIL_PREF[mail.kind] ?? 'mail_updates']) {
        mails.push({ to: m.email, name: m.name, task_id, meeting_id, ...mail });
      }
    },
  };
}
