import React from 'react';
import { CalendarOff, PartyPopper } from 'lucide-react';
import { useTodayHoliday } from '../../hooks/useTodayHoliday';

/** Banner shown across the employee portal on holidays. */
export default function HolidayBanner({ holiday }) {
  if (!holiday) return null;
  const sunday = holiday.isSunday;
  return (
    <div role="status" className="relative flex items-center gap-3 overflow-hidden rounded-card border border-brand-100 bg-surface py-3 pl-5 pr-4 shadow-card">
      <span className="absolute inset-y-0 left-0 w-1 bg-brand-900" aria-hidden="true" />
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100" aria-hidden="true">
        {sunday ? <CalendarOff size={18} /> : <PartyPopper size={18} />}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold leading-5 text-ink">
          {sunday ? 'It’s Sunday, enjoy your weekly off' : `Today is a holiday: ${holiday.name}`}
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
