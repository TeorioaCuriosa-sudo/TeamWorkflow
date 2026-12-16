import { useState } from 'react';
import { Building2, Eraser, Home } from 'lucide-react';
import { errorMessage, post } from '../../api/client';
import type { Place } from '../../api/types';
import { plural } from '../../lib/text';
import { useData, useTeam } from '../../state/data';
import { Button } from '../../ui/Button';
import { Field, Input, Select, Switch } from '../../ui/Fields';
import { Modal } from '../../ui/Modal';
import { FormError } from '../../ui/misc';
import { useToast } from '../../ui/Toast';
import { PLACE_LABEL } from '../../lib/labels';

export const PLACE_ICON: Record<Place, typeof Home> = { remote: Home, office: Building2 };

/** Define o estado (remoto ou escritório) de uma pessoa num intervalo de dias. Cada um só mexe no seu; os administradores em qualquer um. */
export function WorkplaceDialog({ date, onClose }: { date: string; onClose: () => void }) {
  const { data, refresh } = useData();
  const team = useTeam();
  const toast = useToast();
  const [who, setWho] = useState(data.me.id);
  const [from, setFrom] = useState(date);
  const [to, setTo] = useState(date);
  const [weekdays, setWeekdays] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Place | 'clear' | null>(null);

  const people = team.people.filter((m) => m.active);

  function changeFrom(value: string) {
    setFrom(value);
    if (!to || to < value) setTo(value);
  }

  async function apply(place: Place | null) {
    setError('');
    setBusy(place ?? 'clear');
    try {
      const r = await post<{ dates: string[] }>('/api/workplace', { member_id: who, start_date: from, end_date: to, place, weekdays_only: weekdays });
      onClose();
      await refresh();
      toast.success(place ? `${PLACE_LABEL[place]}: ${plural(r.dates.length, 'dia marcado', 'dias marcados')}.` : `Estado limpo em ${plural(r.dates.length, 'dia', 'dias')}.`);
    } catch (ex) {
      setError(errorMessage(ex));
      setBusy(null);
    }
  }

  return (
    <Modal
      title="Estado: remoto ou escritório"
      subtitle="A equipa vê no calendário onde cada pessoa trabalha em cada dia."
      onClose={onClose}
      footer={<><span className="flex-1" /><Button onClick={onClose}>Fechar</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {team.isAdmin && (
          <Field label="Pessoa" className="sm:col-span-2">
            <Select value={who} onChange={(e) => setWho(Number(e.target.value))}>
              {people.map((m) => <option key={m.id} value={m.id}>{m.id === data.me.id ? `${m.name} (eu)` : m.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Primeiro dia">
          <Input type="date" required value={from} onChange={(e) => changeFrom(e.target.value)} />
        </Field>
        <Field label="Último dia">
          <Input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Switch className="sm:col-span-2" checked={weekdays} onChange={setWeekdays} label="Só dias de semana" hint="Salta os sábados e os domingos." />
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button variant="primary" icon={<Home className="size-4" />} loading={busy === 'remote'} disabled={busy !== null} onClick={() => void apply('remote')}>Remoto</Button>
          <Button variant="primary" icon={<Building2 className="size-4" />} loading={busy === 'office'} disabled={busy !== null} onClick={() => void apply('office')}>Escritório</Button>
          <span className="flex-1" />
          <Button icon={<Eraser className="size-4" />} loading={busy === 'clear'} disabled={busy !== null} onClick={() => void apply(null)}>Limpar</Button>
        </div>
        <div className="sm:col-span-2"><FormError>{error}</FormError></div>
      </div>
    </Modal>
  );
}
