import React from 'react';
import { CalendarOff, PartyPopper } from 'lucide-react';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';

/** Banner shown across the employee portal on holidays. */
export default function HolidayBanner({ holiday }) {
  if (!holiday) return null;
  const sunday = holiday.isSunday;
  return (
    <div
      role="status"
      className="relative overflow-hidden rounded-2xl border border-amber-200 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      style={{ background: 'linear-gradient(100deg, #FFF8E6 0%, #FFFBF0 55%, #FFFFFF 100%)' }}
    >
      <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-amber-300/25 blur-2xl" aria-hidden="true" />
      <div className="relative flex items-center gap-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-200" aria-hidden="true">
          {sunday ? <CalendarOff size={20} /> : <PartyPopper size={20} />}
        </span>
        <div className="min-w-0">
          <p className="font-display text-[15px] font-bold leading-tight text-[#0B1B3A]">
            {sunday ? 'It’s Sunday — enjoy your weekly off' : `Today is a holiday: ${holiday.name}`}
          </p>
          <p className="mt-0.5 text-xs text-amber-900/80">The office is closed and punch-in is turned off for today.</p>
        </div>
      </div>
    </div>
  );
}

/** Self-contained version for the layout: fetches status itself and renders nothing on working days. */
export function TodayHolidayBanner() {
  const { holiday } = useTodayHoliday();
  return <HolidayBanner holiday={holiday} />;
}
