import { useState } from 'react';
import { Building2, CalendarDays, CalendarOff, ChevronLeft, ChevronRight, Eye, Home, MapPin, PartyPopper, Pencil, Plus } from 'lucide-react';
import { post } from '../api/client';
import type { Absence, CalendarEvent, Place } from '../api/types';
import { AbsenceDialog } from '../features/absences/AbsenceDialog';
import { Legend, Timeline } from '../features/absences/Timeline';
import { EventDialog, type EventTarget } from '../features/calendar/EventDialog';
import { MeetingRow } from '../features/calendar/MeetingRow';
import { WorkplaceDialog } from '../features/calendar/WorkplaceDialog';
import { MonthGrid } from '../features/calendar/MonthGrid';
import { PresenceStrip } from '../features/people/PresenceStrip';
import { cx } from '../lib/cx';
import { addMonths, cap, holidayName, longDayLabel, monthLabel, rangeLabel, workdaysBetween } from '../lib/dates';
import { canEditAbsence, eventTime, eventsOn, placesOn } from '../lib/calendar';
import { ABSENCE_TYPES, PLACE_LABEL } from '../lib/labels';
import { byTime } from '../lib/meetings';
import { plural } from '../lib/text';
import { useData, useTeam } from '../state/data';
import { useDialogs } from '../state/dialogs';
import { Avatar } from '../ui/Avatar';
import { Button, IconButton } from '../ui/Button';
import { Badge } from '../ui/Chip';
import { Segmented } from '../ui/Fields';
import { Card, CardHeader, EmptyState, PageHeader } from '../ui/misc';

type View = 'month' | 'team';

/** O dia a mostrar quando se muda de mês: hoje, se estiver nesse mês, senão o dia 1. */
const defaultDay = (month: string, today: string) => (today.startsWith(month) ? today : `${month}-01`);

export function CalendarPage() {
  const { data } = useData();
  const { openMeeting, openNewMeeting } = useDialogs();
  const [month, setMonth] = useState(data.currentMonth);
  const [selected, setSelected] = useState(data.today);
  const [view, setView] = useState<View>('month');
  const [editing, setEditing] = useState<Absence | 'new' | null>(null);
  const [eventTarget, setEventTarget] = useState<EventTarget | null>(null);
  const [placeDialog, setPlaceDialog] = useState(false);

  const upcomingMeetings = data.meetings.filter((m) => m.date >= data.today).sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b));
  const pastMeetings = data.meetings.filter((m) => m.date < data.today).sort((a, b) => b.date.localeCompare(a.date) || byTime(b, a)).slice(0, 20);
  const upcomingEvents = data.events.filter((e) => e.end_date >= data.today).sort((a, b) => a.start_date.localeCompare(b.start_date) || a.start_time.localeCompare(b.start_time));
  const upcoming = data.absences.filter((a) => a.end_date >= data.today);
  const past = data.absences.filter((a) => a.end_date < data.today).reverse().slice(0, 30);

  function go(next: string) {
    setMonth(next);
    setSelected(defaultDay(next, data.today));
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Calendário"
        description="Reuniões, eventos, férias, ausências e formações da equipa, e onde cada pessoa trabalha em cada dia."
        actions={
          <>
            <Button icon={<MapPin className="size-4" />} onClick={() => setPlaceDialog(true)}>Remoto / escritório</Button>
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Registar ausência</Button>
            <Button icon={<PartyPopper className="size-4" />} onClick={() => setEventTarget({ date: selected })}>Novo evento</Button>
            <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => openNewMeeting(selected)}>Marcar reunião</Button>
          </>
        }
      />

      <PresenceStrip className="lg:hidden" />

      <Card>
        <CardHeader title="Próximas reuniões" description="Com o link da videochamada, entras com um clique." />
        {upcomingMeetings.length ? (
          <ul className="divide-y divide-line">{upcomingMeetings.slice(0, 8).map((m) => <MeetingRow key={m.id} meeting={m} />)}</ul>
        ) : (
          <EmptyState icon={<CalendarDays />} title="Sem reuniões marcadas" action={<Button onClick={() => openNewMeeting()}>Marcar reunião</Button>}>
            Marca uma reunião, junta o link do Meet, Teams ou Zoom e os convidados recebem um aviso.
          </EmptyState>
        )}
        {upcomingMeetings.length > 8 && <p className="border-t border-line px-5 py-2.5 text-[13px] text-ink-3">Mais {upcomingMeetings.length - 8} no calendário, nos meses seguintes.</p>}
      </Card>

      {upcomingEvents.length > 0 && (
        <Card>
          <CardHeader title="Próximos eventos" description="Visíveis para toda a equipa." />
          <ul className="divide-y divide-line">
            {upcomingEvents.slice(0, 6).map((e) => <EventRow key={e.id} event={e} onOpen={() => setEventTarget({ event: e })} />)}
          </ul>
          {upcomingEvents.length > 6 && <p className="border-t border-line px-5 py-2.5 text-[13px] text-ink-3">Mais {upcomingEvents.length - 6} no calendário, nos meses seguintes.</p>}
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <IconButton label="Mês anterior" variant="secondary" onClick={() => go(addMonths(month, -1))}><ChevronLeft className="size-4" /></IconButton>
          <h2 className="min-w-40 text-center text-[15px] font-semibold text-ink">{cap(monthLabel(month))}</h2>
          <IconButton label="Mês seguinte" variant="secondary" onClick={() => go(addMonths(month, 1))}><ChevronRight className="size-4" /></IconButton>
          {month !== data.currentMonth && <Button size="sm" onClick={() => go(data.currentMonth)}>Este mês</Button>}
          <span className="flex-1" />
          <Segmented<View>
            label="Vista do calendário"
            value={view}
            onChange={setView}
            options={[{ value: 'month', label: 'Mês' }, { value: 'team', label: 'Equipa' }]}
          />
        </div>

        {view === 'month' ? (
          <>
            <MonthGrid month={month} selected={selected} onSelect={setSelected} onOpenMeeting={(m) => openMeeting(m.id)} onOpenAbsence={setEditing} onOpenEvent={(e) => setEventTarget({ event: e })} />
            <DayPanel date={selected} onOpenAbsence={setEditing} onOpenEvent={(e) => setEventTarget({ event: e })} onNewEvent={() => setEventTarget({ date: selected })} />
          </>
        ) : (
          <>
            <Timeline month={month} onEdit={setEditing} />
            <Legend />
          </>
        )}
      </Card>

      <Card>
        <CardHeader title="Ausências em curso e próximas" />
        {upcoming.length ? (
          <ul className="divide-y divide-line">{upcoming.map((a) => <AbsenceRow key={a.id} absence={a} onEdit={setEditing} />)}</ul>
        ) : (
          <EmptyState icon={<CalendarOff />} title="Sem ausências marcadas" action={<Button onClick={() => setEditing('new')}>Registar ausência</Button>}>
            Quando alguém marcar férias, uma ausência ou uma formação, aparece aqui e no calendário.
          </EmptyState>
        )}
      </Card>

      {pastMeetings.length > 0 && (
        <Card>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-[15px] font-semibold text-ink select-none">
              <ChevronRight className="size-4 text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
              Reuniões passadas ({pastMeetings.length})
            </summary>
            <ul className="divide-y divide-line border-t border-line">{pastMeetings.map((m) => <MeetingRow key={m.id} meeting={m} />)}</ul>
          </details>
        </Card>
      )}

      {past.length > 0 && (
        <Card>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3.5 text-[15px] font-semibold text-ink select-none">
              <ChevronRight className="size-4 text-ink-3 transition-transform group-open:rotate-90" aria-hidden />
              Ausências passadas ({past.length})
            </summary>
            <ul className="divide-y divide-line border-t border-line">{past.map((a) => <AbsenceRow key={a.id} absence={a} onEdit={setEditing} />)}</ul>
          </details>
        </Card>
      )}

      {editing && <AbsenceDialog absence={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {eventTarget && <EventDialog target={eventTarget} onClose={() => setEventTarget(null)} />}
      {placeDialog && <WorkplaceDialog date={selected} onClose={() => setPlaceDialog(false)} />}
    </div>
  );
}

/** O que há no dia escolhido na grelha, e o atalho para marcar uma reunião nesse dia. */
function DayPanel({ date, onOpenAbsence, onOpenEvent, onNewEvent }: {
  date: string;
  onOpenAbsence: (a: Absence) => void;
  onOpenEvent: (e: CalendarEvent) => void;
  onNewEvent: () => void;
}) {
  const { data, mutate } = useData();
  const { openNewMeeting } = useDialogs();
  const team = useTeam();
  const meetings = data.meetings.filter((m) => m.date === date).sort(byTime);
  const events = eventsOn(data.events, date);
  const places = placesOn(data, date);
  const mine = places.get(data.me.id);
  const people = team.board;
  const where = (p: Place) => people.filter((m) => places.get(m.id) === p);

  // Um clique marca o meu dia; outro clique no mesmo estado limpa-o.
  const setMine = (p: Place) => mutate(() => post('/api/workplace', { start_date: date, place: mine === p ? null : p }));
  const away = data.absences.filter((a) => a.start_date <= date && a.end_date >= date);
  const holiday = holidayName(date, data.extraHolidays);

  return (
    <section aria-label={`Dia ${longDayLabel(date)}`} className="grid gap-2 border-t border-line px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-sm font-semibold text-ink">{cap(longDayLabel(date))}</h3>
        {date === data.today && <Badge tone="info">Hoje</Badge>}
        {holiday && <Badge tone="danger">{holiday}</Badge>}
        <span className="flex-1" />
        <Button size="sm" icon={<Plus className="size-4" />} onClick={onNewEvent}>Evento neste dia</Button>
        <Button size="sm" icon={<Plus className="size-4" />} onClick={() => openNewMeeting(date)}>Marcar reunião neste dia</Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-surface-2 px-3 py-2.5">
        <span className="text-[13px] font-medium text-ink">Onde trabalho</span>
        {(['office', 'remote'] as const).map((p) => {
          const Icon = p === 'remote' ? Home : Building2;
          return (
            <button
              key={p}
              type="button"
              aria-pressed={mine === p}
              onClick={() => void setMine(p)}
              className={cx(
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors',
                mine === p ? 'border-primary bg-primary text-on-primary' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-3',
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {PLACE_LABEL[p]}
            </button>
          );
        })}
        <span className="flex-1" />
        <p className="text-[13px] text-ink-3">
          {(['office', 'remote'] as const).filter((p) => where(p).length).map((p) => `${PLACE_LABEL[p]}: ${where(p).map((m) => m.name).join(', ')}`).join(' · ') || 'Ainda ninguém marcou o dia.'}
        </p>
      </div>
      {meetings.length === 0 && away.length === 0 && events.length === 0 && <p className="text-[13px] text-ink-3">Nada marcado para este dia.</p>}
      {events.length > 0 && <ul className="divide-y divide-line">{events.map((e) => <EventRow key={e.id} event={e} compact onOpen={() => onOpenEvent(e)} />)}</ul>}
      {meetings.length > 0 && <ul className="divide-y divide-line">{meetings.map((m) => <MeetingRow key={m.id} meeting={m} compact />)}</ul>}
      {away.length > 0 && (
        <ul className="grid gap-1.5">
          {away.map((a) => {
            const m = team.member(a.member_id);
            if (!m) return null;
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                <Avatar name={m.name} color={m.color} size="xs" />
                <span className="font-medium text-ink">{m.name}</span>
                <Badge>{ABSENCE_TYPES[a.type]}</Badge>
                <span className="num text-ink-3">{rangeLabel(a.start_date, a.end_date)}</span>
                {a.note && <span className="text-ink-3">· {a.note}</span>}
                <AbsenceButton absence={a} onOpen={onOpenAbsence} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AbsenceRow({ absence: a, onEdit }: { absence: Absence; onEdit: (a: Absence) => void }) {
  const { data } = useData();
  const team = useTeam();
  const m = team.member(a.member_id);
  if (!m) return null;
  const days = workdaysBetween(a.start_date, a.end_date, data.extraHolidays);
  const now = a.start_date <= data.today && a.end_date >= data.today;

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3">
      <Avatar name={m.name} color={m.color} size="md" />
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm">
          <span className="num font-medium text-ink">{rangeLabel(a.start_date, a.end_date)}</span>
          <span className="text-ink-3"> · {m.name}</span>
        </p>
        {a.note && <p className="text-[13px] text-ink-3">{a.note}</p>}
      </div>
      {now && <Badge tone="success">Agora</Badge>}
      <Badge>{ABSENCE_TYPES[a.type]}</Badge>
      <span className="num text-[13px] text-ink-3">{plural(days, 'dia útil', 'dias úteis')}</span>
      <AbsenceButton absence={a} onOpen={onEdit} />
    </li>
  );
}

/** Editar a ausência, se for minha (ou se for administrador); senão, só ver. */
function AbsenceButton({ absence: a, onOpen }: { absence: Absence; onOpen: (a: Absence) => void }) {
  const { data } = useData();
  const edit = canEditAbsence(data.me, a);
  return (
    <IconButton label={edit ? 'Editar ausência' : 'Ver ausência'} size="sm" onClick={() => onOpen(a)}>
      {edit ? <Pencil className="size-4" /> : <Eye className="size-4" />}
    </IconButton>
  );
}

/** Um evento numa lista: quando é e o título. */
function EventRow({ event: e, onOpen, compact = false }: { event: CalendarEvent; onOpen: () => void; compact?: boolean }) {
  const team = useTeam();
  return (
    <li className={cx('flex flex-wrap items-center gap-x-3 gap-y-1.5', compact ? 'py-2.5' : 'px-5 py-3')}>
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><PartyPopper className="size-4" /></span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 basis-48 rounded-md text-left">
        <span className="block truncate text-sm font-medium text-ink">{e.title}</span>
        <span className="num block truncate text-[13px] text-ink-3">
          {rangeLabel(e.start_date, e.end_date)} · {eventTime(e)}{e.created_by ? ` · ${team.nameOf(e.created_by)}` : ''}
        </span>
      </button>
    </li>
  );
}
