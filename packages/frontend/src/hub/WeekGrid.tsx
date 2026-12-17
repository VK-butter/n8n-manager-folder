import { useRef, useState } from 'preact/hooks';
import { AsciiGlyphCanvas } from './AsciiGlyphCanvas.js';

export type Cell = { day: number; hour: number };

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const STEPS: Record<string, [number, number] | undefined> = {
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
};

/** Alt+Left is the browser's back, so arrows with a modifier are not ours. */
export const hasModifier = (e: KeyboardEvent) => e.altKey || e.ctrlKey || e.metaKey;
export const pad = (n: number) => String(n).padStart(2, '0');
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** 0 = free, 5 = as busy as the busiest hour on screen. A quiet week maps one workflow to one step. */
const level = (count: number, max: number) => (count === 0 ? 0 : Math.ceil((count / Math.max(5, max)) * 5));

export function WeekGrid({ counts, max, now, selected, onSelect, theme }: {
  counts: number[][];
  max: number;
  now: Cell;
  selected: Cell;
  onSelect: (cell: Cell) => void;
  theme: 'dark' | 'light';
}) {
  const [hover, setHover] = useState<Cell | null>(null);
  const field = useRef<HTMLDivElement>(null);
  const pointed = hover ?? selected;

  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEPS[e.key];
    if (!step || hasModifier(e)) return;
    e.preventDefault();
    const next = { day: (selected.day + step[0] + 7) % 7, hour: (selected.hour + step[1] + 24) % 24 };
    onSelect(next);
    field.current?.querySelector<HTMLElement>(`[data-cell="${next.day}-${next.hour}"]`)?.focus();
  };

  return (
    <section class="ch-week" aria-label="Runs per hour">
      <div class="ch-hours" aria-hidden="true">
        {HOURS.map((h) => (
          <span key={h} class={`${h === now.hour ? 'is-now' : ''} ${h === pointed.hour ? 'is-pointed' : ''}`}>
            {pad(h)}
          </span>
        ))}
      </div>
      <div class="ch-days" aria-hidden="true">
        {DAYS.map((d, i) => (
          <span key={d} class={`${i === now.day ? 'is-now' : ''} ${i === pointed.day ? 'is-pointed' : ''}`}>
            {d.slice(0, 3)}
          </span>
        ))}
      </div>
      <div
        ref={field}
        class="ch-field"
        role="grid"
        aria-label="Week by hour. Use the arrow keys to move."
        onKeyDown={onKeyDown}
        onMouseLeave={() => setHover(null)}
      >
        <AsciiGlyphCanvas theme={theme} />
        {counts.map((row, day) => (
          <div key={day} class="ch-row" role="row">
            {row.map((count, hour) => {
              const isSelected = day === selected.day && hour === selected.hour;
              const isNow = day === now.day && hour === now.hour;
              return (
                <button
                  key={hour}
                  type="button"
                  role="gridcell"
                  data-cell={`${day}-${hour}`}
                  class={`ch-cell ch-l${level(count, max)} ${isNow ? 'is-now' : ''}`}
                  aria-selected={isSelected}
                  aria-label={`${DAYS[day]} ${pad(hour)}:00, ${count ? plural(count, 'workflow') : 'free'}${isNow ? ', now' : ''}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => onSelect({ day, hour })}
                  onMouseEnter={() => setHover({ day, hour })}
                >
                  {count || ''}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
