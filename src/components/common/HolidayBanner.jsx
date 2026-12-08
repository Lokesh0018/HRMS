import React from 'react';
import { CalendarOff, PartyPopper } from 'lucide-react';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';

/** Banner shown across the employee portal on holidays. */
export default function HolidayBanner({ holiday }) {
  if (!holiday) return null;
  const sunday = holiday.isSunday;
  return (
    <div role="status" className="flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-warning-50 text-warning-700" aria-hidden="true">
        {sunday ? <CalendarOff size={18} /> : <PartyPopper size={18} />}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 text-ink">
          {sunday ? 'It’s Sunday — enjoy your weekly off' : `Today is a holiday: ${holiday.name}`}
        </p>
        <p className="text-[13px] leading-5 text-ink-3">The office is closed and punch-in is turned off for today.</p>
      </div>
    </div>
  );
}

/** Self-contained version for the layout: fetches status itself and renders nothing on working days. */
export function TodayHolidayBanner() {
  const { holiday } = useTodayHoliday();
  return <HolidayBanner holiday={holiday} />;
}
