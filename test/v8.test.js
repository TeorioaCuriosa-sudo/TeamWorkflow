// Esquema 8: várias pessoas por tarefa, aprovações para os comandantes, avisos ao requerente, ausências próprias,
// lembretes das reuniões, eventos e estados (remoto / escritório).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup } from './helpers.js';
import { openDb, MIGRATIONS } from '../lib/db.js';
import { zonedMs } from '../lib/dates.js';

const CREW = [
  { name: 'Ana', email: 'ana@teoria.pt' },
  { name: 'Bruno', email: 'bruno@teoria.pt', role: 'comandante' },
  { name: 'Carla', email: 'carla@teoria.pt', role: 'comandante' },
  { name: 'Diogo', email: 'diogo@teoria.pt' },
  { name: 'Eva', email: 'eva@teoria.pt' },
];

/** Um pacote web-push de mentira: regista o que seria enviado. */
function fakeLib() {
  const lib = {
    sent: [],
    generateVAPIDKeys: () => ({ publicKey: 'chave-publica-teste', privateKey: 'chave-privada-teste' }),
    async sendNotification(subscription, payload) {
      lib.sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload) });
    },
  };
  return lib;
}
const dev = (n) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/dispositivo-${n}`,
  keys: { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, n)]).toString('base64url'), auth: Buffer.alloc(16, n).toString('base64url') },
});

async function team(opts = {}) {
  const lib = fakeLib();
  const t = await setup({ people: CREW, pushLoader: async () => lib, ...opts });
  t.lib = lib;
  t.idle = () => t.app.flushMail();
  t.push = async (who, n) => t.users[who].call('POST', '/api/push/subscribe', dev(n));
  t.notes = async (who) => (await t.users[who].call('GET', '/api/notifications')).data.items;
  t.state = async (who = 'Ana') => (await t.users[who].call('GET', '/api/state')).data;
  t.mailsTo = (who) => t.mailer.sent.filter((m) => m.to === `${who.toLowerCase()}@teoria.pt`);
  return t;
}
const task = async (c, body) => (await c.call('POST', '/api/tasks', { kind: 'flex', ...body })).data;

// ---------- várias pessoas na mesma tarefa ----------

test('uma tarefa com várias pessoas: todas a veem, todas a podem tratar, e só quem não é da tarefa fica de fora', async () => {
  const t = await team();
  const created = await t.users.Ana.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Campanha', assignee_ids: [t.ids.Bruno, t.ids.Carla, t.ids.Ana] });
  assert.equal(created.status, 201);
  const tk = created.data;
  assert.equal(tk.member_id, t.ids.Ana, 'a principal é a da faixa onde nasceu');
  assert.deepEqual(tk.assignee_ids, [t.ids.Ana, t.ids.Bruno, t.ids.Carla]);
  assert.match((await t.notes('Bruno'))[0].text, /juntou-te/);
  assert.equal((await t.notes('Ana')).length, 0, 'quem criou não se avisa a si própria');

  // Quem está na tarefa trata dela; quem não está, não.
  assert.equal((await t.users.Bruno.call('PATCH', `/api/tasks/${tk.id}`, { status: 'doing' })).status, 200);
  assert.equal((await t.users.Diogo.call('PATCH', `/api/tasks/${tk.id}`, { status: 'done' })).status, 403);
  assert.match((await t.notes('Carla'))[0].text, /Bruno marcou/);
  assert.match((await t.notes('Ana'))[0].text, /Bruno marcou/);
  assert.equal((await t.users.Carla.call('POST', `/api/tasks/${tk.id}/events`, { text: 'Já tenho os textos.' })).status, 201);
  assert.match((await t.notes('Bruno'))[0].text, /Carla escreveu/);

  // O estado vem com as pessoas; o histórico conta a tarefa uma vez no mês e uma vez por pessoa.
  const st = await t.state('Diogo');
  assert.deepEqual(st.tasks.find((x) => x.id === tk.id).assignee_ids, [t.ids.Ana, t.ids.Bruno, t.ids.Carla]);
  const month = (await t.users.Ana.call('GET', '/api/history')).data.find((m) => m.month === st.month);
  assert.equal(month.total, 1);
  assert.deepEqual(month.members.map((m) => m.member_id).sort(), [t.ids.Ana, t.ids.Bruno, t.ids.Carla].sort());
});

test('juntar e tirar pessoas: qualquer uma da tarefa junta; só sai quem quer (ou o administrador tira); fica sempre alguém', async () => {
  const t = await team();
  const tk = await task(t.users.Ana, { member_id: t.ids.Ana, title: 'Relatório', assignee_ids: [t.ids.Bruno] });
  const people = async () => (await t.users.Ana.call('GET', `/api/tasks/${tk.id}`)).data.task.assignee_ids;

  assert.equal((await t.users.Bruno.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Ana, t.ids.Bruno, t.ids.Diogo] })).status, 200);
  assert.deepEqual(await people(), [t.ids.Ana, t.ids.Bruno, t.ids.Diogo]);
  assert.match((await t.notes('Diogo'))[0].text, /Bruno juntou-te/);
  assert.equal((await t.users.Eva.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Eva] })).status, 403, 'quem não é da tarefa não a muda');

  // Um membro não tira os outros...
  assert.equal((await t.users.Bruno.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Ana, t.ids.Bruno] })).status, 403);
  // ...mas sai ele próprio.
  assert.equal((await t.users.Diogo.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Ana, t.ids.Bruno] })).status, 200);
  assert.deepEqual(await people(), [t.ids.Ana, t.ids.Bruno]);
  assert.equal((await t.users.Diogo.call('PATCH', `/api/tasks/${tk.id}`, { status: 'done' })).status, 403, 'já não é da tarefa');
  assert.equal((await t.admin.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Ana] })).status, 200, 'o administrador tira quem quiser');
  assert.equal((await t.admin.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [] })).status, 400);
  assert.equal((await t.admin.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [999] })).status, 400);

  // Se a principal sai, passa a principal a primeira das que ficam.
  await t.users.Ana.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Ana, t.ids.Carla] });
  assert.equal((await t.users.Ana.call('PATCH', `/api/tasks/${tk.id}`, { assignee_ids: [t.ids.Carla] })).data.member_id, t.ids.Carla);
  const history = (await t.users.Carla.call('GET', `/api/tasks/${tk.id}`)).data.events.map((e) => e.text).join('|');
  assert.match(history, /Juntou/);
  assert.match(history, /Saiu da tarefa/);
});

test('um pedido a uma pessoa pode ir a várias; quem pediu fica a ver o estado, só na aplicação', async () => {
  const t = await team();
  const r = await t.users.Diogo.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Traduzir folheto', assignee_ids: [t.ids.Eva] });
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.assignee_ids, [t.ids.Ana, t.ids.Eva]);
  assert.equal(r.data.requested_by, t.ids.Diogo);
  for (const who of ['Ana', 'Eva']) assert.match((await t.notes(who))[0].text, /pediu-te/);
  // Eva (a segunda pessoa) também trata do pedido.
  assert.equal((await t.users.Eva.call('PATCH', `/api/tasks/${r.data.id}`, { status: 'doing' })).status, 200);
  assert.match((await t.notes('Diogo'))[0].text, /Eva marcou/);
});

test('o CSV mostra todas as pessoas da tarefa e a cópia de segurança leva as tabelas novas', async () => {
  const t = await team();
  await task(t.admin, { member_id: t.ids.Ana, title: 'Em equipa', assignee_ids: [t.ids.Bruno] });
  const csv = (await t.admin.call('GET', `/api/export/${(await t.state()).month}.csv`)).data;
  assert.match(csv, /Ana, Bruno/);
  const backup = (await t.admin.call('GET', '/api/backup')).data;
  for (const k of ['task_assignees', 'approval_audience', 'events', 'workplaces']) assert.ok(Array.isArray(backup[k]), k);
  assert.equal(backup.task_assignees.length, 1);
});

test('remover uma pessoa: a tarefa partilhada fica com as outras', async () => {
  const t = await team();
  const tk = await task(t.admin, { member_id: t.ids.Ana, title: 'Em equipa', assignee_ids: [t.ids.Bruno] });
  assert.equal((await t.admin.call('DELETE', `/api/members/${t.ids.Ana}`, { discard_open: true })).status, 200);
  const after = (await t.admin.call('GET', `/api/tasks/${tk.id}`)).data.task;
  assert.equal(after.member_id, t.ids.Bruno, 'o Bruno passa a ser a pessoa principal');
  assert.deepEqual(after.assignee_ids, [t.ids.Bruno]);
});

// ---------- avisos das atualizações a quem pediu a tarefa ----------

test('quem pediu a tarefa vê as atualizações no sino, sem email nem aviso no computador', async () => {
  const t = await team();
  await t.users.Diogo.call('PATCH', '/api/me', { mail_updates: true });
  assert.equal((await t.push('Diogo', 1)).status, 200);
  const tk = (await t.users.Diogo.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Rever contrato' })).data;
  await t.idle();
  t.mailer.sent.length = 0;
  t.lib.sent.length = 0;

  assert.equal((await t.users.Ana.call('POST', `/api/tasks/${tk.id}/events`, { text: 'Já li metade.' })).status, 201);
  await t.idle();
  const bell = (await t.notes('Diogo'))[0];
  assert.equal(bell.type, 'comment');
  assert.match(bell.text, /Ana escreveu em “Rever contrato”, que pediste: Já li metade\./);
  assert.equal(t.mailsTo('Diogo').length, 0, 'sem email');
  assert.equal(t.lib.sent.length, 0, 'sem aviso no computador');
  assert.equal((await t.users.Diogo.call('GET', '/api/notifications')).data.unread >= 1, true);

  // Mesmo que já tenha comentado, o requerente continua só no sino.
  await t.users.Diogo.call('POST', `/api/tasks/${tk.id}/events`, { text: 'Obrigado!' });
  await t.users.Ana.call('POST', `/api/tasks/${tk.id}/events`, { text: 'Quase.' });
  await t.idle();
  assert.equal(t.mailsTo('Diogo').length, 0);
});

// ---------- aprovações: quem pediu a tarefa e os comandantes ----------

test('o pedido de aprovação vai a quem pediu a tarefa e a todos os comandantes; o primeiro a responder fecha-o', async () => {
  const t = await team();
  const tk = (await t.users.Diogo.call('POST', '/api/tasks', { kind: 'flex', member_id: t.ids.Ana, title: 'Folheto final' })).data;
  const asked = await t.users.Ana.call('POST', `/api/tasks/${tk.id}/approval`, { note: 'Podem ver?' });
  assert.equal(asked.status, 201);
  const audience = [t.ids.Diogo, t.ids.Bruno, t.ids.Carla];
  const detail = (await t.users.Ana.call('GET', `/api/tasks/${tk.id}`)).data;
  assert.deepEqual(detail.approvals[0].approver_ids, audience);
  assert.deepEqual((await t.state('Ana')).tasks.find((x) => x.id === tk.id).approval.approver_ids, audience);
  await t.idle();
  for (const who of ['Diogo', 'Bruno', 'Carla']) {
    assert.equal((await t.state(who)).pending_approvals.length, 1, who);
    assert.equal((await t.notes(who))[0].type, 'approval_request', who);
    assert.equal(t.mailsTo(who).some((m) => /Pedido de aprovação/.test(m.subject)), true, `${who} recebe o email`);
  }
  assert.equal((await t.state('Ana')).pending_approvals.length, 0);
  assert.equal((await t.state('Eva')).pending_approvals.length, 0);

  // Quem não está no pedido não responde; um comandante responde e fecha-o para os outros.
  assert.equal((await t.users.Eva.call('POST', `/api/approvals/${asked.data.id}/decision`, { decision: 'approved' })).status, 403);
  assert.equal((await t.users.Carla.call('POST', `/api/approvals/${asked.data.id}/decision`, { decision: 'approved', note: 'Ótimo.' })).status, 200);
  assert.equal((await t.users.Bruno.call('POST', `/api/approvals/${asked.data.id}/decision`, { decision: 'rejected' })).status, 409);
  assert.match((await t.notes('Ana'))[0].text, /Carla aprovou/);
  for (const who of ['Diogo', 'Bruno']) {
    assert.match((await t.notes(who))[0].text, /Carla aprovou .* já está respondido/, who);
    assert.equal((await t.state(who)).pending_approvals.length, 0, who);
  }
  await t.idle();
  assert.equal(t.mailsTo('Bruno').filter((m) => /Aprovada/.test(m.subject)).length, 0, 'os outros só veem no sino');
  assert.equal(t.mailsTo('Ana').filter((m) => /Aprovada/.test(m.subject)).length, 1, 'quem pediu recebe o email do resultado');
});

test('aprovação numa tarefa sem requerente: vai aos comandantes; pode juntar-se uma pessoa; o administrador responde sempre; cancelar avisa todos', async () => {
  const t = await team();
  const tk = await task(t.users.Ana, { member_id: t.ids.Ana, title: 'Post do blog' });
  const first = await t.users.Ana.call('POST', `/api/tasks/${tk.id}/approval`, { approver_id: t.ids.Eva });
  assert.equal(first.status, 201);
  assert.deepEqual((await t.users.Ana.call('GET', `/api/tasks/${tk.id}`)).data.approvals[0].approver_ids, [t.ids.Eva, t.ids.Bruno, t.ids.Carla]);
  assert.equal(first.data.approver_id, t.ids.Eva, 'a pessoa escolhida fica como principal');
  assert.equal((await t.users.Ana.call('POST', `/api/tasks/${tk.id}/approval`, {})).status, 409, 'só um pedido pendente');
  assert.equal((await t.users.Diogo.call('POST', `/api/tasks/${tk.id}/approval`, {})).status, 403, 'só quem tem a tarefa pede');
  assert.equal((await t.users.Ana.call('POST', `/api/approvals/${first.data.id}/cancel`)).status, 200);
  for (const who of ['Eva', 'Bruno', 'Carla']) assert.match((await t.notes(who))[0].text, /cancelou o pedido/, who);

  const second = await t.users.Ana.call('POST', `/api/tasks/${tk.id}/approval`, { approver_id: t.ids.Ana });
  assert.equal(second.status, 400, 'não se pede a si própria');
  const third = await t.users.Ana.call('POST', `/api/tasks/${tk.id}/approval`, {});
  assert.equal(third.status, 201);
  assert.equal((await t.admin.call('POST', `/api/approvals/${third.data.id}/decision`, { decision: 'rejected', note: 'Falta o título.' })).status, 200);
});

test('um membro de uma tarefa partilhada pode pedir aprovação; sem comandantes nem requerente vão os administradores', async () => {
  const t = await setup({ people: [{ name: 'Ana', email: 'ana@teoria.pt' }, { name: 'Diogo', email: 'diogo@teoria.pt' }] });
  const tk = await task(t.users.Ana, { member_id: t.ids.Ana, title: 'Parceria', assignee_ids: [t.ids.Diogo] });
  const asked = await t.users.Diogo.call('POST', `/api/tasks/${tk.id}/approval`, {});
  assert.equal(asked.status, 201, 'Diogo é da tarefa');
  assert.deepEqual((await t.users.Diogo.call('GET', `/api/tasks/${tk.id}`)).data.approvals[0].approver_ids, [t.ids.admin]);
  assert.equal((await t.admin.call('GET', '/api/state')).data.pending_approvals.length, 1);
});

// ---------- ausências: cada um mexe nas suas ----------

test('ausências: cada pessoa só mexe nas suas; o administrador mexe em todas', async () => {
  const t = await team();
  const mine = await t.users.Ana.call('POST', '/api/absences', { start_date: '2026-10-20', end_date: '2026-10-22', type: 'ferias' });
  assert.equal(mine.status, 201);
  assert.equal(mine.data.member_id, t.ids.Ana, 'sem indicar a pessoa, é a própria');
  assert.equal((await t.users.Ana.call('POST', '/api/absences', { member_id: t.ids.Bruno, start_date: '2026-10-20', end_date: '2026-10-22' })).status, 403);
  assert.equal((await t.users.Bruno.call('PATCH', `/api/absences/${mine.data.id}`, { note: 'x' })).status, 403);
  assert.equal((await t.users.Bruno.call('DELETE', `/api/absences/${mine.data.id}`)).status, 403);
  assert.equal((await t.users.Ana.call('PATCH', `/api/absences/${mine.data.id}`, { member_id: t.ids.Bruno })).status, 403, 'nem a passa a outra pessoa');
  assert.equal((await t.state('Bruno')).absences.length, 1, 'continuam todas à vista');
  assert.equal((await t.users.Ana.call('PATCH', `/api/absences/${mine.data.id}`, { note: 'Praia' })).status, 200);
  const forDiogo = await t.admin.call('POST', '/api/absences', { member_id: t.ids.Diogo, start_date: '2026-10-26', end_date: '2026-10-27', type: 'formacao' });
  assert.equal(forDiogo.status, 201, 'o administrador marca a de qualquer pessoa');
  assert.equal((await t.admin.call('PATCH', `/api/absences/${forDiogo.data.id}`, { note: 'Curso' })).status, 200);
  assert.equal((await t.users.Diogo.call('DELETE', `/api/absences/${forDiogo.data.id}`)).status, 200, 'e cada um apaga as suas');
  assert.equal((await t.admin.call('DELETE', `/api/absences/${mine.data.id}`)).status, 200);
});

// ---------- reuniões: convites e lembretes ----------

const meetingBody = (over = {}) => ({ title: 'Ponto semanal', date: '2026-10-20', start_time: '10:00', end_time: '10:30', ...over });

test('o email do convite segue a preferência de reuniões; quem a desliga só recebe o aviso na aplicação', async () => {
  const t = await team();
  await t.users.Diogo.call('PATCH', '/api/me', { mail_meetings: false });
  await t.users.Carla.call('POST', '/api/meetings', meetingBody({ attendee_ids: [t.ids.Bruno, t.ids.Diogo] }));
  await t.idle();
  assert.equal(t.mailsTo('Bruno').length, 1);
  assert.match(t.mailsTo('Bruno')[0].subject, /Reunião: Ponto semanal/);
  assert.equal(t.mailsTo('Diogo').length, 0);
  assert.match((await t.notes('Diogo'))[0].text, /convidou-te/);
  const me = (await t.users.Diogo.call('GET', '/api/state')).data.me;
  assert.equal(me.mail_meetings, false);
  assert.equal(me.push_meetings, true);
});

test('lembrete um dia antes (email, sino e aviso no computador) e outro 15 minutos antes (sem email)', async () => {
  const t = await team();
  await t.push('Bruno', 1);
  await t.push('Diogo', 2);
  await t.users.Diogo.call('PATCH', '/api/me', { push_meetings: false });
  const m = (await t.users.Carla.call('POST', '/api/meetings', meetingBody({ attendee_ids: [t.ids.Bruno, t.ids.Diogo], link: 'meet.google.com/abc-defg-hij' }))).data;
  await t.idle();
  const baseMails = t.mailer.sent.length;
  const baseNotes = (await t.notes('Bruno')).length;
  t.lib.sent.length = 0;

  // Ainda cedo (outubro em Lisboa: 10:00 locais são 09:00 UTC).
  t.setNow('2026-10-19T08:30:00Z');
  t.app.maintenance();
  await t.idle();
  assert.equal((await t.notes('Bruno')).length, baseNotes);

  // Um dia antes.
  t.setNow('2026-10-19T09:01:00Z');
  t.app.maintenance();
  await t.idle();
  const early = (await t.notes('Bruno'))[0];
  assert.equal(early.type, 'meeting_reminder');
  assert.match(early.text, /Lembrete: “Ponto semanal” é amanhã, às 10:00/);
  assert.equal(early.meeting_id, m.id);
  const mail = t.mailsTo('Bruno').at(-1);
  assert.match(mail.subject, /Lembrete: Ponto semanal, amanhã às 10:00/);
  assert.match(mail.text, /meet\.google\.com\/abc-defg-hij/);
  assert.equal(t.mailer.sent.length, baseMails + 3, 'um email para cada pessoa da reunião (o Diogo só desligou os avisos no computador)');
  assert.equal(t.lib.sent.filter((s) => s.endpoint.endsWith('-1')).length, 1, 'Bruno recebe o aviso no computador');
  assert.equal(t.lib.sent.filter((s) => s.endpoint.endsWith('-2')).length, 0, 'Diogo desligou os avisos de reuniões');
  assert.equal(t.lib.sent[0].payload.title, 'Lembrete de reunião');

  // Não se repete.
  t.setNow('2026-10-19T12:00:00Z');
  t.app.maintenance();
  await t.idle();
  assert.equal((await t.notes('Bruno')).filter((n) => n.type === 'meeting_reminder').length, 1);

  // E 15 minutos antes: sino e computador, sem email.
  const mailsBefore = t.mailer.sent.length;
  t.setNow('2026-10-20T08:46:00Z');
  t.app.maintenance();
  await t.idle();
  const last = (await t.notes('Bruno'))[0];
  assert.equal(last.type, 'meeting_reminder');
  assert.match(last.text, /começa daqui a 14 minutos, às 10:00/);
  assert.equal(t.mailer.sent.length, mailsBefore, 'sem email no lembrete curto');
  assert.equal(t.lib.sent.filter((s) => s.endpoint.endsWith('-1')).length, 2);
  t.app.maintenance();
  assert.equal((await t.notes('Bruno')).filter((n) => n.type === 'meeting_reminder').length, 2, 'nem este se repete');
});

test('lembretes: reunião marcada em cima da hora só tem o curto; mudar a hora refaz os lembretes; passou, não avisa', async () => {
  const t = await team();
  // Agora são 11:00 locais de dia 15; esta é amanhã às 08:00 (21 horas): já está dentro do dia de antecedência.
  const soon = (await t.users.Carla.call('POST', '/api/meetings', meetingBody({ title: 'Em cima', date: '2026-10-16', start_time: '08:00', end_time: '08:30', attendee_ids: [t.ids.Bruno] }))).data;
  t.app.maintenance();
  assert.equal((await t.notes('Bruno')).filter((n) => n.type === 'meeting_reminder').length, 0, 'convidado agora: não se lembra já a seguir');
  t.setNow('2026-10-16T06:50:00Z'); // 07:50 locais
  t.app.maintenance();
  const reminders = (await t.notes('Bruno')).filter((n) => n.type === 'meeting_reminder');
  assert.equal(reminders.length, 1);
  assert.match(reminders[0].text, /Em cima/);

  // Mudar a hora volta a armar os lembretes.
  const moved = (await t.users.Carla.call('PATCH', `/api/meetings/${soon.id}`, { date: '2026-10-22', start_time: '15:00', end_time: '15:30' })).status;
  assert.equal(moved, 200);
  t.setNow('2026-10-21T14:05:00Z'); // 15:05 locais de dia 21 (24 horas antes das 14:00Z de dia 22 já passaram: a meia hora é 15:00 locais = 14:00Z)
  t.app.maintenance();
  assert.equal((await t.notes('Bruno')).filter((n) => n.type === 'meeting_reminder').length, 2);
  assert.match((await t.notes('Bruno'))[0].text, /Em cima.* é amanhã, às 15:00/);

  // Uma reunião que já começou há muito tempo (servidor parado) não avisa.
  const old = (await t.users.Carla.call('POST', '/api/meetings', meetingBody({ title: 'Antiga', date: '2026-10-25', start_time: '09:00', end_time: '09:30', attendee_ids: [t.ids.Bruno] }))).data;
  t.setNow('2026-10-25T12:00:00Z');
  const before = (await t.notes('Bruno')).length;
  t.app.maintenance();
  assert.equal((await t.notes('Bruno')).length, before);
  assert.equal(t.app.db.prepare('SELECT reminded_at FROM meetings WHERE id = ?').get(old.id).reminded_at !== null, true, 'fica marcada para não voltar a tentar');
});

test('lembretes: MEETING_REMINDER_MIN=0 e MEETING_REMINDER_EARLY_H=0 desligam-nos; as horas são ajustáveis', async () => {
  const off = await team({ env: { MEETING_REMINDER_MIN: '0', MEETING_REMINDER_EARLY_H: '0' } });
  await off.users.Carla.call('POST', '/api/meetings', meetingBody({ attendee_ids: [off.ids.Bruno] }));
  off.setNow('2026-10-20T08:55:00Z');
  off.app.maintenance();
  assert.equal((await off.notes('Bruno')).filter((n) => n.type === 'meeting_reminder').length, 0);

  const wide = await team({ env: { MEETING_REMINDER_EARLY_H: '48', MEETING_REMINDER_MIN: '30' } });
  await wide.users.Carla.call('POST', '/api/meetings', meetingBody({ attendee_ids: [wide.ids.Bruno] }));
  wide.setNow('2026-10-18T09:30:00Z');
  wide.app.maintenance();
  assert.match((await wide.notes('Bruno'))[0].text, /Lembrete: “Ponto semanal” é terça-feira, 20 de outubro, às 10:00/);
  wide.setNow('2026-10-20T08:35:00Z');
  wide.app.maintenance();
  assert.match((await wide.notes('Bruno'))[0].text, /começa daqui a 25 minutos/);
});

test('zonedMs: acerta a hora de Lisboa no verão e no inverno', () => {
  assert.equal(new Date(zonedMs('2026-10-20', '10:00', 'Europe/Lisbon')).toISOString(), '2026-10-20T09:00:00.000Z');
  assert.equal(new Date(zonedMs('2026-12-01', '10:00', 'Europe/Lisbon')).toISOString(), '2026-12-01T10:00:00.000Z');
  assert.equal(new Date(zonedMs('2026-10-25', '09:30', 'Europe/Lisbon')).toISOString(), '2026-10-25T09:30:00.000Z', 'dia da mudança de hora');
});

// ---------- eventos ----------

test('eventos: toda a gente cria e vê; só quem criou e os administradores alteram e apagam', async () => {
  const t = await team();
  const ev = await t.users.Ana.call('POST', '/api/events', { title: 'Almoço da equipa', start_date: '2026-10-23', end_date: '2026-10-23', start_time: '12:30', end_time: '14:00', notes: 'No restaurante.' });
  assert.equal(ev.status, 201);
  assert.equal(ev.data.created_by, t.ids.Ana);
  assert.equal((await t.state('Diogo')).events.length, 1);
  assert.equal((await t.users.Bruno.call('PATCH', `/api/events/${ev.data.id}`, { title: 'Outro' })).status, 403);
  assert.equal((await t.users.Bruno.call('DELETE', `/api/events/${ev.data.id}`)).status, 403);
  const upd = await t.users.Ana.call('PATCH', `/api/events/${ev.data.id}`, { end_date: '2026-10-24', end_time: '' , start_time: ''});
  assert.equal(upd.status, 200);
  assert.equal(upd.data.end_date, '2026-10-24');
  assert.equal(upd.data.start_time, '');

  for (const bad of [
    { title: '', start_date: '2026-10-23' },
    { title: 'x', start_date: '2026-13-01' },
    { title: 'x', start_date: '2026-10-23', end_date: '2026-10-22' },
    { title: 'x', start_date: '2026-10-23', start_time: '25:00' },
    { title: 'x', start_date: '2026-10-23', end_time: '10:00' },
    { title: 'x', start_date: '2026-10-23', start_time: '10:00', end_time: '09:00' },
    { title: 'x', start_date: '2026-10-23', end_date: '2028-10-23' },
  ]) assert.equal((await t.users.Ana.call('POST', '/api/events', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await t.admin.call('PATCH', `/api/events/${ev.data.id}`, { title: 'Almoço de Natal' })).status, 200);
  assert.equal((await t.admin.call('DELETE', `/api/events/${ev.data.id}`)).status, 200);
  assert.equal((await t.admin.call('DELETE', `/api/events/${ev.data.id}`)).status, 404);
  assert.equal((await t.state('Ana')).events.length, 0);
  assert.equal((await t.anon().call('POST', '/api/events', { title: 'x', start_date: '2026-10-23' })).status, 401);
});

// ---------- estados: remoto ou escritório ----------

test('estados: cada pessoa define os seus dias (remoto ou escritório); o administrador define os de qualquer um', async () => {
  const t = await team();
  const week = await t.users.Ana.call('POST', '/api/workplace', { start_date: '2026-10-19', end_date: '2026-10-25', place: 'remote', weekdays_only: true });
  assert.equal(week.status, 200);
  assert.equal(week.data.dates.length, 5, 'sem sábado nem domingo');
  const rows = (await t.state('Bruno')).workplaces.filter((w) => w.member_id === t.ids.Ana);
  assert.equal(rows.length, 5);
  assert.ok(rows.every((w) => w.place === 'remote'));

  // Mudar um dia só.
  assert.equal((await t.users.Ana.call('POST', '/api/workplace', { start_date: '2026-10-21', place: 'office' })).status, 200);
  const wed = (await t.state('Ana')).workplaces.find((w) => w.member_id === t.ids.Ana && w.date === '2026-10-21');
  assert.equal(wed.place, 'office');

  // Cada um só mexe no seu.
  assert.equal((await t.users.Ana.call('POST', '/api/workplace', { member_id: t.ids.Bruno, start_date: '2026-10-21', place: 'remote' })).status, 403);
  assert.equal((await t.users.Bruno.call('POST', '/api/workplace', { member_id: t.ids.Ana, start_date: '2026-10-21', place: null })).status, 403);
  assert.equal((await t.admin.call('POST', '/api/workplace', { member_id: t.ids.Bruno, start_date: '2026-10-21', place: 'office' })).status, 200);
  assert.equal((await t.state('Ana')).workplaces.filter((w) => w.date === '2026-10-21').length, 2);

  // Limpar, validar.
  assert.equal((await t.users.Ana.call('POST', '/api/workplace', { start_date: '2026-10-19', end_date: '2026-10-23', place: null })).status, 200);
  assert.equal((await t.state('Ana')).workplaces.filter((w) => w.member_id === t.ids.Ana).length, 0);
  for (const bad of [
    { start_date: '2026-10-19', place: 'casa' },
    { start_date: 'ontem', place: 'remote' },
    { start_date: '2026-10-19', end_date: '2026-10-10', place: 'remote' },
    { start_date: '2026-10-19', end_date: '2027-03-19', place: 'remote' },
    { member_id: 999, start_date: '2026-10-19', place: 'remote' },
  ]) assert.equal((await t.admin.call('POST', '/api/workplace', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await t.anon().call('POST', '/api/workplace', { start_date: '2026-10-19', place: 'remote' })).status, 401);
});

test('estados: só se enviam os mais recentes e os muito antigos são limpos', async () => {
  const t = await team();
  const put = t.app.db.prepare('INSERT INTO workplaces (member_id, date, place) VALUES (?, ?, ?)');
  put.run(t.ids.Ana, '2025-01-10', 'office'); // há mais de 400 dias
  put.run(t.ids.Ana, '2026-06-01', 'remote'); // há mais de 62 dias
  put.run(t.ids.Ana, '2026-10-14', 'remote');
  const dates = (await t.state('Ana')).workplaces.map((w) => w.date);
  assert.deepEqual(dates, ['2026-10-14']);
  t.app.maintenance();
  assert.equal(t.app.db.prepare('SELECT COUNT(*) AS n FROM workplaces').get().n, 2);
});

// ---------- migração ----------

test('migração: uma base do esquema 7 sobe ao atual, os pedidos pendentes ficam com quem aprova e os lembretes não disparam sobre o passado', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-v7-'));
  const file = path.join(dir, 'antiga.db');
  const old = new DatabaseSync(file);
  for (let v = 0; v < 7; v += 1) old.exec(MIGRATIONS[v]);
  old.exec('PRAGMA user_version = 7');
  old.prepare(`INSERT INTO members (name, color, active, email, password_hash, created_at) VALUES ('Rita', '#ccc', 1, 'rita@teoria.pt', 'x', 'antes')`).run();
  old.prepare(`INSERT INTO members (name, color, active, email, password_hash, created_at) VALUES ('Rui', '#ddd', 1, 'rui@teoria.pt', 'x', 'antes')`).run();
  old.prepare(`INSERT INTO tasks (member_id, title, kind, status, month, origin_month, position, created_at) VALUES (1, 'Antiga', 'flex', 'todo', '2026-10', '2026-10', 1, 'antes')`).run();
  old.prepare(`INSERT INTO approvals (task_id, requested_by, approver_id, status, request_note, created_at) VALUES (1, 1, 2, 'pending', '', 'antes')`).run();
  old.prepare(`INSERT INTO meetings (title, date, start_time, end_time, created_by, created_at) VALUES ('Antiga', '2026-10-01', '10:00', '10:30', 1, 'antes')`).run();
  old.close();

  const db = openDb(file);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.deepEqual(db.prepare('SELECT approval_id, member_id FROM approval_audience').all().map((r) => ({ ...r })), [{ approval_id: 1, member_id: 2 }]);
  const rita = db.prepare(`SELECT mail_meetings, push_meetings FROM members WHERE name = 'Rita'`).get();
  assert.deepEqual({ ...rita }, { mail_meetings: 1, push_meetings: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM task_assignees').get().n, 0);
  for (const tbl of ['events', 'workplaces']) assert.ok(db.prepare('SELECT name FROM sqlite_master WHERE name = ?').get(tbl), tbl);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
