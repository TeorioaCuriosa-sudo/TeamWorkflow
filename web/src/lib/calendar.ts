// Pequenas regras do calendário que a interface partilha: quem mexe em quê, eventos e estados (remoto / escritório).

import type { AppState, Absence, CalendarEvent, Me, Place } from '../api/types';

/** Cada pessoa mexe nas suas ausências; os administradores mexem em todas. */
export const canEditAbsence = (me: Pick<Me, 'id' | 'role'>, a: Pick<Absence, 'member_id'>) => me.role === 'admin' || a.member_id === me.id;

/** Só quem criou o evento, ou um administrador, o altera. */
export const canEditEvent = (me: Pick<Me, 'id' | 'role'>, e: Pick<CalendarEvent, 'created_by'>) => me.role === 'admin' || e.created_by === me.id;

export const eventsOn = (events: CalendarEvent[], date: string) =>
  events.filter((e) => e.start_date <= date && e.end_date >= date).sort((a, b) => a.start_time.localeCompare(b.start_time) || a.id - b.id);

/** "12:30–14:00", "a partir das 12:30" ou "Dia inteiro". */
export const eventTime = (e: Pick<CalendarEvent, 'start_time' | 'end_time'>) =>
  e.start_time ? (e.end_time ? `${e.start_time}–${e.end_time}` : `a partir das ${e.start_time}`) : 'Dia inteiro';

/** Onde cada pessoa trabalha num dia: member_id → sítio (só as que o definiram). */
export function placesOn(data: Pick<AppState, 'workplaces'>, date: string): Map<number, Place> {
  const out = new Map<number, Place>();
  for (const w of data.workplaces) if (w.date === date) out.set(w.member_id, w.place);
  return out;
}
