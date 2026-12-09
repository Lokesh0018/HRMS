import { useEffect, useState } from 'react';
import { Cake, PartyPopper } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

const firstName = (name) => (name || '').trim().split(/\s+/)[0] || name;

function joinNames(names) {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Shown below the header on every page.
 *  - To the birthday person: a celebratory "Happy Birthday" banner.
 *  - To everyone else: who has a birthday today, so they can send wishes.
 */
export function BirthdayBanner() {
  const { user } = useAuth();
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get('/employees/birthdays-today')
      .then((res) => { if (alive) setData(res); })
      .catch(() => { if (alive) setData({ people: [], isMyBirthday: false }); });
    return () => { alive = false; };
  }, [user?.id]);

  if (!data || !data.people || data.people.length === 0) return null;

  if (data.isMyBirthday) {
    return (
      <div role="status" className="relative flex items-center gap-3 overflow-hidden rounded-card border border-brand-100 bg-surface py-3 pl-5 pr-4 shadow-card">
        <span className="absolute inset-y-0 left-0 w-1 bg-brand-500" aria-hidden="true" />
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100" aria-hidden="true">
          <PartyPopper size={18} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-5 text-ink">
            Happy Birthday, {firstName(user?.full_name)}!
          </p>
          <p className="text-[13px] leading-5 text-ink-3">Wishing you a wonderful year ahead from everyone at SHM Technologies.</p>
        </div>
      </div>
    );
  }

  const others = data.people.filter((p) => !p.isMe);
  if (others.length === 0) return null;
  const names = others.map((p) => firstName(p.full_name));

  return (
    <div role="status" className="relative flex items-center gap-3 overflow-hidden rounded-card border border-brand-100 bg-surface py-3 pl-5 pr-4 shadow-card">
        <span className="absolute inset-y-0 left-0 w-1 bg-brand-500" aria-hidden="true" />
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100" aria-hidden="true">
        <Cake size={18} />
      </span>
      <p className="min-w-0 text-sm leading-5 text-ink-2">
        Today is <span className="font-semibold text-ink">{joinNames(names)}</span>’s birthday. Send your wishes!
      </p>
    </div>
  );
}

export default BirthdayBanner;
