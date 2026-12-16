import type { FormEvent } from 'react';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { del, errorMessage, patch, post } from '../../api/client';
import type { CalendarEvent } from '../../api/types';
import { canEditEvent, eventTime } from '../../lib/calendar';
import { rangeLabel } from '../../lib/dates';
import { linkify } from '../../lib/text';
import { useData, useTeam } from '../../state/data';
import { Button } from '../../ui/Button';
import { Field, Input, Switch, Textarea } from '../../ui/Fields';
import { Modal, useConfirm } from '../../ui/Modal';
import { FormError } from '../../ui/misc';

/** O que abrir: um evento já criado ou um novo (à partida num dia). */
export type EventTarget = { event: CalendarEvent } | { date: string };

/** Criar, ver ou alterar um evento da equipa. Quem não o criou (e não é administrador) só o vê. */
export function EventDialog({ target, onClose }: { target: EventTarget; onClose: () => void }) {
  const { data } = useData();
  const existing = 'event' in target ? data.events.find((e) => e.id === target.event.id) ?? null : null;

  if ('event' in target && !existing) {
    return (
      <Modal title="Evento" onClose={onClose} footer={<><span className="flex-1" /><Button onClick={onClose}>Fechar</Button></>}>
        <p className="text-sm text-ink-2">Este evento já não existe. Pode ter sido apagado.</p>
      </Modal>
    );
  }
  if (existing && !canEditEvent(data.me, existing)) return <EventDetails event={existing} onClose={onClose} />;
  return <EventForm existing={existing} date={'date' in target ? target.date : data.today} onClose={onClose} />;
}

function EventDetails({ event: e, onClose }: { event: CalendarEvent; onClose: () => void }) {
  const team = useTeam();
  return (
    <Modal
      title={e.title}
      subtitle={`Criado por ${team.nameOf(e.created_by)}`}
      onClose={onClose}
      footer={<><span className="flex-1" /><Button onClick={onClose}>Fechar</Button></>}
    >
      <div className="grid gap-3 text-sm">
        <p className="num font-medium text-ink">{rangeLabel(e.start_date, e.end_date)} · {eventTime(e)}</p>
        {e.notes && <p className="break-words whitespace-pre-wrap text-ink-2">{linkify(e.notes)}</p>}
        <p className="text-[13px] text-ink-3">Só quem criou o evento, ou um administrador, o pode alterar.</p>
      </div>
    </Modal>
  );
}

function EventForm({ existing, date, onClose }: { existing: CalendarEvent | null; date: string; onClose: () => void }) {
  const { refresh, mutate } = useData();
  const team = useTeam();
  const confirm = useConfirm();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [from, setFrom] = useState(existing?.start_date ?? date);
  const [to, setTo] = useState(existing?.end_date ?? date);
  const [allDay, setAllDay] = useState(existing ? !existing.start_time : true);
  const [start, setStart] = useState(existing?.start_time || '09:00');
  const [end, setEnd] = useState(existing?.end_time || '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function changeFrom(value: string) {
    setFrom(value);
    if (!to || to < value) setTo(value);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    const payload = { title, start_date: from, end_date: to, start_time: allDay ? '' : start, end_time: allDay ? '' : end, notes };
    try {
      if (existing) await patch(`/api/events/${existing.id}`, payload);
      else await post('/api/events', payload);
      onClose();
      await refresh();
    } catch (ex) {
      setError(errorMessage(ex));
      setBusy(false);
    }
  }

  async function remove() {
    if (!existing) return;
    if (!(await confirm({ title: 'Apagar evento?', message: 'O evento sai do calendário de toda a equipa.', confirmLabel: 'Apagar', tone: 'danger' }))) return;
    onClose();
    await mutate(() => del(`/api/events/${existing.id}`));
  }

  return (
    <Modal
      title={existing ? 'Evento' : 'Novo evento'}
      subtitle={existing ? `Criado por ${team.nameOf(existing.created_by)}` : 'Toda a equipa vê o evento no calendário.'}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          {existing && <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => void remove()}>Apagar</Button>}
          <span className="flex-1" />
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" loading={busy}>{existing ? 'Guardar' : 'Criar evento'}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Título" className="sm:col-span-2">
          <Input data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="Ex.: Almoço de equipa, feira, formação" />
        </Field>
        <Field label="Primeiro dia">
          <Input type="date" required value={from} onChange={(e) => changeFrom(e.target.value)} />
        </Field>
        <Field label="Último dia">
          <Input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Switch className="sm:col-span-2" checked={allDay} onChange={setAllDay} label="Dia inteiro" />
        {!allDay && (
          <>
            <Field label="Hora de início">
              <Input type="time" required value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Hora de fim (opcional)">
              <Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </>
        )}
        <Field label="Notas (opcional)" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} placeholder="Onde, quem leva o quê, links…" />
        </Field>
        <div className="sm:col-span-2"><FormError>{error}</FormError></div>
      </div>
    </Modal>
  );
}
