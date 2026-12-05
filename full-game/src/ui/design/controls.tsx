import type { ReactNode } from 'react';
import { useGame } from '../../game/store';

function Label({ id, label, estimate, unset }: { id: string; label: string; estimate?: boolean; unset?: boolean }) {
  return (
    <div className="ctl-label">
      <span className="dec-id">{id}</span>
      <span>{label}</span>
      {estimate && (
        <span className="est" title="Engineering estimate, not a published figure">
          ⚠
        </span>
      )}
      {unset && <span className="unset">not decided</span>}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  const guided = useGame((s) => s.mode === 'guided');
  return guided ? <div className="ctl-hint">{children}</div> : null;
}

export interface Option<T extends string> {
  value: T;
  label: string;
  sub?: string;
  warn?: boolean;
}

/** A decision with discrete options. `value` is null until the engineer picks one. */
export function Choice<T extends string>(props: {
  id: string;
  label: string;
  value: T | null;
  options: Option<T>[];
  onChange: (v: T) => void;
  hint?: ReactNode;
  cards?: boolean;
  estimate?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className={`ctl ${props.value === null ? 'pending' : ''}`}>
      <Label id={props.id} label={props.label} estimate={props.estimate} unset={props.value === null} />
      <div className={props.cards ? 'choice-cards' : 'choice-seg'}>
        {props.options.map((o) => (
          <button
            key={o.value}
            disabled={props.disabled}
            className={`${props.value === o.value ? 'on' : ''} ${o.warn ? 'warn' : ''}`}
            onClick={() => props.onChange(o.value)}
          >
            <span className="opt-label">{o.label}</span>
            {props.cards && o.sub && <span className="opt-sub">{o.sub}</span>}
          </button>
        ))}
      </div>
      {props.hint && <Hint>{props.hint}</Hint>}
    </div>
  );
}

/** A numeric decision. Shows "—" until the engineer moves the slider for the first time. */
export function Slider(props: {
  id: string;
  label: string;
  value: number | null;
  range: { min: number; max: number; step: number; unit: string };
  onChange: (v: number) => void;
  format?: (v: number) => string;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  const { min, max, step, unit } = props.range;
  const v = props.value;
  const text = v === null ? '—' : props.format ? props.format(v) : `${v.toLocaleString('en-US')} ${unit}`;
  return (
    <div className={`ctl ${v === null ? 'pending' : ''}`}>
      <div className="ctl-row">
        <Label id={props.id} label={props.label} unset={v === null} />
        <span className="ctl-value">{text}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={props.disabled}
        value={v ?? min}
        className={v === null ? 'unset' : ''}
        onChange={(e) => props.onChange(Number(e.target.value))}
        onClick={(e) => v === null && props.onChange(Number((e.target as HTMLInputElement).value))}
      />
      {props.hint && <Hint>{props.hint}</Hint>}
    </div>
  );
}

/** Yes/No decision that starts undecided. */
export function YesNo(props: { id: string; label: string; value: boolean | null; onChange: (v: boolean) => void; hint?: ReactNode; disabled?: boolean }) {
  return (
    <div className={`ctl ${props.value === null ? 'pending' : ''}`}>
      <div className="ctl-row">
        <Label id={props.id} label={props.label} unset={props.value === null} />
        <div className="choice-seg compact">
          <button disabled={props.disabled} className={props.value === true ? 'on' : ''} onClick={() => props.onChange(true)}>Yes</button>
          <button disabled={props.disabled} className={props.value === false ? 'on' : ''} onClick={() => props.onChange(false)}>No</button>
        </div>
      </div>
      {props.hint && <Hint>{props.hint}</Hint>}
    </div>
  );
}
