// Calendário da equipa: eventos (toda a gente cria e vê; só quem criou e os administradores alteram)
// e o estado de cada dia de cada pessoa, "Remoto" ou "Escritório" (cada um define o seu; os administradores definem o de qualquer um).
import { isDate, addDays, weekdayOf } from './dates.js';
import { tx } from './db.js';
import { isAdmin } from './perms.js';
import { bad, forbidden, id as idv, notFound, oneOf, text } from './validate.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_EVENT_DAYS = 366;
const MAX_RANGE_DAYS = 92;

const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

// ---------- eventos ----------

export const listEvents = (db) => db.prepare('SELECT * FROM events ORDER BY start_date, start_time, id').all();

const getEvent = (db, eid) => {
  const row = db.prepare('SELECT * FROM events WHERE id = ?').get(eid);
  if (!row) throw notFound('Evento não encontrado.');
  return row;
};

function eventFields(input, existing = {}) {
  const title = text(input.title, 'O título', { max: 120, required: existing.title === undefined }) ?? existing.title;
  if (!title) throw bad('O título é obrigatório.');
  const start_date = input.start_date === undefined ? existing.start_date : input.start_date;
  const end_date = input.end_date === undefined || input.end_date === null || input.end_date === '' ? (input.start_date !== undefined ? start_date : existing.end_date ?? start_date) : input.end_date;
  if (!isDate(start_date)) throw bad('Data de início inválida.');
  if (!isDate(end_date)) throw bad('Data de fim inválida.');
  if (end_date < start_date) throw bad('A data de fim não pode ser anterior à de início.');
  if (daysBetween(start_date, end_date) >= MAX_EVENT_DAYS) throw bad('Um evento não pode durar mais de um ano.');
  const pick = (k) => (input[k] === undefined ? existing[k] ?? '' : input[k] ?? '');
  const start_time = pick('start_time');
  const end_time = pick('end_time');
  if (start_time && !TIME.test(start_time)) throw bad('Hora de início inválida.');
  if (end_time && !TIME.test(end_time)) throw bad('Hora de fim inválida.');
  if (end_time && !start_time) throw bad('Indica a hora de início.');
  if (start_time && end_time && start_date === end_date && end_time <= start_time) throw bad('O evento tem de acabar depois de começar.');
  const notes = text(input.notes, 'As notas', { max: 1000 }) ?? existing.notes ?? '';
  return { title, start_date, end_date, start_time, end_time, notes };
}

export function createEvent(db, input, { nowIso, actor }) {
  const f = eventFields(input);
  const res = db
    .prepare('INSERT INTO events (title, start_date, end_date, start_time, end_time, notes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(f.title, f.start_date, f.end_date, f.start_time, f.end_time, f.notes, actor.id, nowIso);
  return getEvent(db, Number(res.lastInsertRowid));
}

const canChange = (row, actor) => isAdmin(actor) || row.created_by === actor.id;

export function updateEvent(db, eid, input, { actor }) {
  const existing = getEvent(db, eid);
  if (!canChange(existing, actor)) throw forbidden('Só quem criou o evento (ou um administrador) o pode alterar.');
  const f = eventFields(input, existing);
  db.prepare('UPDATE events SET title = ?, start_date = ?, end_date = ?, start_time = ?, end_time = ?, notes = ? WHERE id = ?')
    .run(f.title, f.start_date, f.end_date, f.start_time, f.end_time, f.notes, eid);
  return getEvent(db, eid);
}

export function deleteEvent(db, eid, { actor }) {
  const existing = getEvent(db, eid);
  if (!canChange(existing, actor)) throw forbidden('Só quem criou o evento (ou um administrador) o pode apagar.');
  db.prepare('DELETE FROM events WHERE id = ?').run(eid);
}

// ---------- estados: remoto ou escritório ----------

/** Só os últimos dois meses e o futuro: o que a interface mostra. */
export const listWorkplaces = (db, fromDate) =>
  db.prepare('SELECT member_id, date, place FROM workplaces WHERE date >= ? ORDER BY date, member_id').all(fromDate);

/**
 * Define (ou limpa, com `place: null`) o sítio de uma pessoa num dia ou num intervalo de dias.
 * Cada pessoa só mexe no seu; os administradores mexem no de qualquer uma. Com `weekdays_only`, salta sábados e domingos.
 */
export function setWorkplace(db, input, { actor }) {
  const memberId = input.member_id === undefined || input.member_id === null ? actor.id : idv(input.member_id, 'Pessoa');
  if (memberId !== actor.id && !isAdmin(actor)) throw forbidden('Só podes mudar o teu estado.');
  const m = db.prepare('SELECT id, removed_at FROM members WHERE id = ?').get(memberId);
  if (!m || m.removed_at) throw bad('Pessoa inexistente.');
  const start = input.start_date ?? input.date;
  const end = input.end_date === undefined || input.end_date === null || input.end_date === '' ? start : input.end_date;
  if (!isDate(start)) throw bad('Data inválida.');
  if (!isDate(end)) throw bad('Data de fim inválida.');
  if (end < start) throw bad('A data de fim não pode ser anterior à de início.');
  if (daysBetween(start, end) >= MAX_RANGE_DAYS) throw bad('Escolhe no máximo três meses de cada vez.');
  const place = input.place === null ? null : oneOf(input.place, ['remote', 'office'], 'Estado');
  const weekdaysOnly = Boolean(input.weekdays_only);

  const dates = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (weekdaysOnly && [0, 6].includes(weekdayOf(d))) continue;
    dates.push(d);
  }
  tx(db, () => {
    if (place === null) {
      const del = db.prepare('DELETE FROM workplaces WHERE member_id = ? AND date = ?');
      for (const d of dates) del.run(memberId, d);
    } else {
      const up = db.prepare(
        'INSERT INTO workplaces (member_id, date, place) VALUES (?, ?, ?) ON CONFLICT(member_id, date) DO UPDATE SET place = excluded.place',
      );
      for (const d of dates) up.run(memberId, d, place);
    }
  });
  return { member_id: memberId, place, dates };
}

/** Os estados de há mais de um ano já não interessam a ninguém. */
export function pruneWorkplaces(db, today) {
  db.prepare('DELETE FROM workplaces WHERE date < ?').run(addDays(today, -400));
}
