import type { Member } from '../../api/types';
import { cx, vars } from '../../lib/cx';

/**
 * As pessoas de uma tarefa: botões que se ligam e desligam (a primeira da lista é a principal, onde o cartão nasceu).
 * `locked` são pessoas que não se podem tirar daqui (quem não é administrador só tira a si próprio).
 */
export function PeoplePicker({ people, value, onChange, locked = [], disabled, label = 'Pessoas' }: {
  people: Member[];
  value: number[];
  onChange: (ids: number[]) => void;
  locked?: number[];
  disabled?: boolean;
  label?: string;
}) {
  const toggle = (id: number) => {
    if (value.includes(id)) {
      if (value.length === 1) return; // a tarefa precisa de pelo menos uma pessoa
      onChange(value.filter((x) => x !== id));
    } else {
      onChange([...value, id]);
    }
  };

  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {people.map((m) => {
        const on = value.includes(m.id);
        const stuck = (on && locked.includes(m.id)) || (on && value.length === 1);
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={on}
            disabled={disabled || stuck}
            title={stuck && !disabled ? (value.length === 1 ? 'A tarefa precisa de pelo menos uma pessoa' : 'Só um administrador tira outras pessoas') : undefined}
            onClick={() => toggle(m.id)}
            style={vars({ '--c': m.color })}
            className={cx(
              'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors disabled:cursor-default',
              on ? 'tint border-[var(--c)] text-ink' : 'border-line-strong bg-surface text-ink-2 hover:bg-surface-3',
            )}
          >
            <span aria-hidden className="size-2 rounded-full bg-[var(--c)]" />
            {m.name}
          </button>
        );
      })}
    </div>
  );
}
