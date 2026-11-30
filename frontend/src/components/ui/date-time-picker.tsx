import { useState } from 'react';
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

// Replaces `<input type="datetime-local">` with the same "YYYY-MM-DDTHH:mm" value,
// and ignores the offset as the native input does. `zone` only labels the clock the value is in.
export function DateTimePicker({
    value,
    onChange,
    disabled,
    className,
    zone,
    'aria-label': ariaLabel,
}: {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    className?: string;
    zone?: string;
    'aria-label'?: string;
}) {
    const [open, setOpen] = useState(false);
    const parsed = parseValue(value);
    // What was typed in the time box, kept only for the value it was typed against. When
    // the incoming value moves on, the typed text is stale and the value's own time wins.
    const [typed, setTyped] = useState<{ value: string; time: string } | null>(null);
    const time = typed?.value === value ? typed.time : (parsed?.time ?? '00:00');

    function commitDate(date: Date) {
        onChange(toValue(date, time));
    }

    function commitTime(next: string) {
        setTyped({ value, time: next });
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
                    title={zone ? `Shown in your time zone, ${zone}` : undefined}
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
                <div className="flex items-center gap-2 pt-3 mt-1 border-t border-line">
                    <span className="text-[11px] text-mute">Time</span>
                    <input
                        type="time"
                        aria-label="Time"
                        value={time}
                        onChange={(e) => commitTime(e.target.value)}
                        className="h-8 flex-1 rounded-md border border-line bg-panel px-2 text-xs font-mono text-text focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-acc"
                    />
                    {zone && <span className="text-[11px] text-mute whitespace-nowrap">{zone}</span>}
                </div>
            </PopoverContent>
        </Popover>
    );
}
