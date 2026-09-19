import { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Calendar } from './calendar';
import { cn } from '../../lib/utils';

function pad(n: number): string {
    return String(n).padStart(2, '0');
}

/** Parses the "YYYY-MM-DDTHH:mm" wall-clock value `datetime-local` also speaks. */
function parseValue(value: string): { date: Date; time: string } | null {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!match) return null;
    const [, y, mo, d, h, mi] = match;
    return { date: new Date(Number(y), Number(mo) - 1, Number(d)), time: `${h}:${mi}` };
}

function toValue(date: Date, time: string): string {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${time}`;
}

/**
 * A calendar + time popover standing in for `<input type="datetime-local">`. Same
 * "YYYY-MM-DDTHH:mm" wall-clock contract in and out, so callers that already round-trip
 * through `toPickerValue`/`fromPickerValue` don't need to change: this widget never
 * looks at what offset that wall-clock time belongs to, just like the native input.
 */
export function DateTimePicker({
    value,
    onChange,
    disabled,
    className,
    'aria-label': ariaLabel,
}: {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    className?: string;
    'aria-label'?: string;
}) {
    const [open, setOpen] = useState(false);
    const parsed = parseValue(value);
    const [time, setTime] = useState(parsed?.time ?? '00:00');

    useEffect(() => {
        if (parsed) setTime(parsed.time);
        // Only resync when the incoming value changes, not on every local `time` edit.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    function commitDate(date: Date) {
        onChange(toValue(date, time));
    }

    function commitTime(next: string) {
        setTime(next);
        if (parsed) onChange(toValue(parsed.date, next));
    }

    const label = parsed
        ? `${parsed.date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}, ${parsed.time}`
        : value;

    return (
        <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    disabled={disabled}
                    aria-label={ariaLabel}
                    className={cn(
                        'inline-flex items-center gap-1 h-6 rounded border px-1.5 text-[11px] font-mono bg-transparent cursor-pointer disabled:cursor-not-allowed disabled:opacity-60',
                        className,
                    )}
                >
                    <CalendarClock className="h-3 w-3 shrink-0 opacity-70" />
                    <span>{label}</span>
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto">
                <Calendar
                    mode="single"
                    selected={parsed?.date}
                    defaultMonth={parsed?.date}
                    onSelect={(date) => date && commitDate(date)}
                    autoFocus
                />
                <div className="flex items-center gap-2 pt-3 mt-1 border-t border-hairline dark:border-hairline-dark">
                    <span className="text-[11px] text-ink-mute dark:text-on-dark-mute">Time</span>
                    <input
                        type="time"
                        value={time}
                        onChange={(e) => commitTime(e.target.value)}
                        className="h-8 flex-1 rounded-md border border-hairline dark:border-hairline-dark bg-canvas dark:bg-primary-panel px-2 text-xs font-mono text-ink dark:text-on-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-mid dark:focus-visible:ring-teal-bright"
                    />
                </div>
            </PopoverContent>
        </Popover>
    );
}
