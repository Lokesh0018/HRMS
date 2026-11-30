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
      <div
        role="status"
        className="relative overflow-hidden rounded-2xl border border-pink-200 px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        style={{ background: 'linear-gradient(100deg,#FFF0F6 0%,#F5F3FF 55%,#FFFFFF 100%)' }}
      >
        <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-pink-300/25 blur-2xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-pink-100 text-pink-600 ring-1 ring-pink-200" aria-hidden="true">
            <PartyPopper size={20} />
          </span>
          <div className="min-w-0">
            <p className="font-display text-[15px] font-bold leading-tight text-[#0B1B3A]">
              🎉 Happy Birthday, {firstName(user?.full_name)}!
            </p>
            <p className="mt-0.5 text-xs text-pink-900/80">Wishing you a wonderful year ahead from everyone at SHM Technologies.</p>
          </div>
        </div>
      </div>
    );
  }

  const others = data.people.filter((p) => !p.isMe);
  if (others.length === 0) return null;
  const names = others.map((p) => firstName(p.full_name));

  return (
    <div
      role="status"
      className="relative overflow-hidden rounded-2xl border border-amber-200 px-5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      style={{ background: 'linear-gradient(100deg,#FFF8E6 0%,#FFFBF0 55%,#FFFFFF 100%)' }}
    >
      <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-amber-300/20 blur-2xl" aria-hidden="true" />
      <div className="relative flex items-center gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-200" aria-hidden="true">
          <Cake size={18} />
        </span>
        <p className="min-w-0 text-sm text-[#0B1B3A]">
          🎂 Today is <span className="font-semibold">{joinNames(names)}</span>’s birthday{others.length > 1 ? '' : ''} — send your wishes!
        </p>
      </div>
    </div>
  );
}

export default BirthdayBanner;
