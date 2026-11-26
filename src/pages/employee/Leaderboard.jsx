import React, { useState, useEffect, useMemo } from 'react';
import { 
  Trophy, Medal, Star, CheckCircle, Flame, 
  Crown, Users, Sparkles, Loader2, BarChart2, ShieldCheck, TrendingUp
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';

export default function Leaderboard() {
  const { user } = useAuth();
  const { themeConfig } = useTheme();
  const isIntern = user?.role === 'Intern';
  const isAdminOrHr = user?.role === 'Admin' || user?.role === 'HR';

  const [scope, setScope] = useState(isIntern ? 'intern' : 'staff'); // 'staff' | 'intern' | 'global'
  const [rankings, setRankings] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchLeaderboard();
  }, [scope]);

  // Real-Time WebSocket Listeners for Instant Leaderboard Sync
  useRealtimeEvent('leaderboard:updated', () => fetchLeaderboard());
  useRealtimeEvent('rewards:updated', () => fetchLeaderboard());

  const fetchLeaderboard = async () => {
    setLoading(true);
    try {
      const endpoint = scope === 'intern' 
        ? '/rewards/leaderboard/intern' 
        : scope === 'staff' 
          ? '/rewards/leaderboard/staff' 
          : '/rewards/leaderboard/global';
      
      const data = await api.get(endpoint);

      let rawRankings = (data.leaderboard || []).map(m => ({
        ...m,
        reward_points: Number(m.reward_points) || 0,
        completed_tasks: Number(m.completed_tasks) || 0,
        attendance_count: Number(m.attendance_count) || 0
      }));

      if (scope === 'staff') {
        rawRankings = rawRankings.filter(m => String(m.role || '').trim().toLowerCase() === 'staff');
      } else if (scope === 'intern') {
        rawRankings = rawRankings.filter(m => String(m.role || '').trim().toLowerCase() === 'intern');
      } else {
        rawRankings = rawRankings.filter(m => {
          const r = String(m.role || '').trim().toLowerCase();
          return r === 'staff' || r === 'intern';
        });
      }

      // Sort descending by reward points, then completed tasks
      rawRankings.sort((a, b) => (b.reward_points - a.reward_points) || (b.completed_tasks - a.completed_tasks) || String(a.full_name || '').localeCompare(String(b.full_name || '')));

      setRankings(rawRankings);
    } catch (err) {
      console.error('Error fetching leaderboard:', err);
      setRankings([]);
    } finally {
      setLoading(false);
    }
  };

  const maxPoints = useMemo(() => {
    return Math.max(...rankings.map(r => r.reward_points), 100);
  }, [rankings]);

  // Top 3 Podium Members
  const top1 = rankings[0];
  const top2 = rankings[1];
  const top3 = rankings[2];

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-5xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 bg-gradient-to-bl from-amber-400/20 via-yellow-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Trophy size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              {isIntern ? 'Intern Cohort Standings' : isAdminOrHr ? 'Talent Merit Bar Tracking' : 'Community Performance Standings'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Performance Leaderboard & Bar Rankings
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            {isAdminOrHr 
              ? 'View-only tracking of Staff & Intern points in comparative visual bars. (Admin & HR do not participate).' 
              : 'Ranked in real-time by verified deliverables, milestone badges, and task completions.'}
          </p>
        </div>

        {/* Scope Selector */}
        {!isIntern && (
          <div className="flex bg-white/90 p-1.5 rounded-2xl border border-slate-200 shadow-xs relative z-10">
            <button
              type="button"
              onClick={() => setScope('staff')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                scope === 'staff' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Top Staff
            </button>
            <button
              type="button"
              onClick={() => setScope('intern')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                scope === 'intern' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Interns Cohort
            </button>
            {isAdminOrHr && (
              <button
                type="button"
                onClick={() => setScope('global')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  scope === 'global' ? 'bg-slate-950 text-cyan-300 shadow-sm' : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                All Personnel
              </button>
            )}
          </div>
        )}
      </div>

      {/* TOP 3 PODIUM CARDS */}
      {!loading && rankings.length >= 3 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          
          {/* Rank 2: Silver */}
          {top2 && (
            <div className="vibrant-glass-card p-5 text-center relative overflow-hidden order-2 sm:order-1 border-slate-200/90 flex flex-col justify-between">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-slate-300 to-slate-400"></div>
              <div>
                <span className="text-2xl block mb-1">🥈</span>
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Rank #2 Silver</span>
                <h3 className="font-black text-slate-900 text-sm mt-1 truncate">{top2.full_name}</h3>
                <span className="text-[11px] text-slate-500 font-medium block">{top2.designation || top2.role}</span>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100">
                <span className="text-lg font-black font-mono text-slate-800">{top2.reward_points} pts</span>
              </div>
            </div>
          )}

          {/* Rank 1: Gold Champion */}
          {top1 && (
            <div className="vibrant-glass-card p-6 text-center relative overflow-hidden order-1 sm:order-2 border-amber-300/80 shadow-lg shadow-amber-500/10 scale-105 z-10 bg-gradient-to-b from-amber-50/70 to-white flex flex-col justify-between">
              <div className="absolute top-0 inset-x-0 h-2 bg-gradient-to-r from-amber-400 to-yellow-500"></div>
              <div>
                <span className="text-3xl block mb-1 animate-bounce">👑</span>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-3 py-0.5 rounded-full inline-block">
                  Rank #1 Champion
                </span>
                <h3 className="font-black text-slate-950 text-base mt-1.5 truncate">{top1.full_name}</h3>
                <span className="text-xs text-slate-600 font-semibold block">{top1.designation || top1.role}</span>
              </div>
              <div className="mt-4 pt-3 border-t border-amber-100">
                <span className="text-2xl font-black font-mono text-amber-800">{top1.reward_points} pts</span>
              </div>
            </div>
          )}

          {/* Rank 3: Bronze */}
          {top3 && (
            <div className="vibrant-glass-card p-5 text-center relative overflow-hidden order-3 sm:order-3 border-orange-200/90 flex flex-col justify-between">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-orange-400 to-amber-600"></div>
              <div>
                <span className="text-2xl block mb-1">🥉</span>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 block">Rank #3 Bronze</span>
                <h3 className="font-black text-slate-900 text-sm mt-1 truncate">{top3.full_name}</h3>
                <span className="text-[11px] text-slate-500 font-medium block">{top3.designation || top3.role}</span>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100">
                <span className="text-lg font-black font-mono text-orange-700">{top3.reward_points} pts</span>
              </div>
            </div>
          )}

        </div>
      )}

      {/* Admin View-Only Note */}
      {isAdminOrHr && (
        <div className="p-4 rounded-3xl bg-white/90 border border-slate-200/80 flex items-center gap-3 text-xs text-slate-700 font-semibold shadow-xs">
          <ShieldCheck size={18} style={{ color: themeConfig.primary }} className="shrink-0" />
          <span>
            <strong>View-Only Analytics:</strong> Administrators and HR managers allocate merit awards but do not accumulate personal leaderboard points.
          </span>
        </div>
      )}

      {/* PRIMARY FEATURE: INTERACTIVE COMPARATIVE RANKINGS BARS */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <BarChart2 size={18} />
            </div>
            <h2 className="text-base font-bold text-slate-950">Merit Points Performance Bars</h2>
          </div>
          <span className="text-xs font-mono font-black text-slate-400">Score Out of Max ({maxPoints} pts)</span>
        </div>

        {loading ? (
          <div className="py-16 text-center text-slate-400 font-bold text-xs">
            <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
            <span>Loading leaderboard bar rankings...</span>
          </div>
        ) : rankings.length === 0 ? (
          <div className="py-16 text-center text-slate-400 font-bold text-xs">
            No active merit rankings recorded for this cohort yet.
          </div>
        ) : (
          <div className="space-y-4">
            {rankings.map((member, idx) => {
              const pct = Math.max(12, Math.round((member.reward_points / maxPoints) * 100));
              const isFirst = idx === 0;
              const isSecond = idx === 1;
              const isThird = idx === 2;
              const isCurrentUser = member.id === user?.id;

              return (
                <div 
                  key={member.id} 
                  className={`p-4 rounded-2xl border transition-all ${
                    isCurrentUser 
                      ? 'bg-sky-50/60 border-sky-300 shadow-md shadow-sky-500/10' 
                      : 'bg-white/80 border-slate-200/80 hover:bg-white hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-2.5 text-xs">
                    
                    {/* Rank Badge & Member Info */}
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 shadow-2xs ${
                        isFirst ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300' :
                        isSecond ? 'bg-slate-200 text-slate-800' :
                        isThird ? 'bg-orange-200 text-orange-950' :
                        'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}>
                        {isFirst ? '🥇' : isSecond ? '🥈' : isThird ? '🥉' : `#${idx + 1}`}
                      </div>

                      <div className="w-8 h-8 rounded-xl bg-slate-950 text-cyan-300 font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                        <ProtectedAvatar
                          src={member.avatar_url}
                          alt={member.full_name}
                          fallback={member.full_name?.charAt(0)}
                          className="w-full h-full object-cover rounded-xl"
                        />
                      </div>

                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="text-slate-950 font-black">{member.full_name}</strong>
                          {isCurrentUser && (
                            <span className="px-2 py-0.2 rounded-full text-[9px] font-black uppercase text-white shadow-xs" style={{ background: themeConfig.gradient }}>
                              You
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 font-medium">
                          {member.designation || member.role} • {member.completed_tasks || 0} tasks finished
                        </span>
                      </div>
                    </div>

                    {/* Points Value */}
                    <div className="text-right">
                      <span className="font-mono font-black text-sm block" style={{ color: isFirst ? '#d97706' : themeConfig.primary }}>
                        {member.reward_points} pts
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{pct}% Relative</span>
                    </div>
                  </div>

                  {/* Visual Performance Bar */}
                  <div className="w-full h-4 bg-slate-200/80 rounded-full overflow-hidden p-0.5 flex shadow-inner">
                    <div 
                      className="h-full rounded-full transition-all duration-1000 shadow-sm flex items-center justify-end pr-2"
                      style={{
                        width: `${pct}%`,
                        background: isFirst 
                          ? 'linear-gradient(90deg, #f59e0b 0%, #eab308 100%)' 
                          : isSecond 
                            ? 'linear-gradient(90deg, #64748b 0%, #94a3b8 100%)' 
                            : themeConfig.gradient || themeConfig.primary
                      }}
                    >
                      {pct > 25 && (
                        <span className="text-[9px] font-black text-white font-mono drop-shadow-xs">
                          {member.reward_points}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
}
