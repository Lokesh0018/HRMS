import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Send, KeyRound, ShieldAlert, History, Bot, Eye, EyeOff, Copy, Check, RefreshCw,
  Loader2, X, Search, AlertTriangle, CheckCircle2, XCircle, ChevronLeft, ChevronRight, BellRing
} from 'lucide-react';
import { api } from '../../api/client';
import { formatISTDateTime } from '../../utils/timezone';
import {
  PageHeader, Card, CardHeader, CardBody, CardFooter, StatCard, Button, IconButton, Badge,
  EmptyState, SkeletonRows, Skeleton, Callout, DescriptionList, Toolbar,
  Table, THead, TH, TR, TD, FIELD, cn
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 25;

const TABS = [
  { key: 'active', label: 'Active codes', icon: KeyRound },
  { key: 'history', label: 'Code history', icon: History },
  { key: 'alerts', label: 'Telegram alerts', icon: BellRing },
  { key: 'features', label: 'Bot features', icon: Bot }
];

function Pill({ tone = 'neutral', children, title }) {
  return <Badge tone={tone} dot title={title}>{children}</Badge>;
}

function Chip({ mono, children }) {
  return (
    <span className={cn('inline-flex max-w-full break-all rounded-md border border-line bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-ink-2', mono && 'font-mono')}>{children}</span>
  );
}

function ListSkeleton() {
  return <div className="p-5"><SkeletonRows rows={4} /></div>;
}

function Employee({ name, code, sub }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-medium text-ink">{name || 'Unknown'}</p>
      <p className="truncate text-xs text-ink-3">{[code, sub].filter(Boolean).join(' · ') || '—'}</p>
    </div>
  );
}

function relativeTime(ts, now) {
  if (!ts) return '';
  const diff = new Date(ts).getTime() - now;
  if (isNaN(diff)) return '';
  const mins = Math.round(Math.abs(diff) / 60000);
  let txt;
  if (mins < 1) txt = 'less than a minute';
  else if (mins < 60) txt = `${mins} min`;
  else if (mins < 1440) txt = `${Math.round(mins / 60)} h`;
  else txt = `${Math.round(mins / 1440)} d`;
  return diff >= 0 ? `in ${txt}` : `${txt} ago`;
}

/** Secret code in a monospace well, with reveal / copy controls. */
function CodeCell({ code, revealed, onToggle, copied, onCopy }) {
  if (!code) return <span className="text-xs text-ink-4">—</span>;
  return (
    <div className="inline-flex items-center gap-0.5 rounded-control border border-line bg-subtle py-0.5 pl-2.5 pr-0.5">
      <span className="min-w-[3.5rem] font-mono text-[13px] font-semibold tracking-wider text-ink tabular-nums">{revealed ? code : '••••'}</span>
      <IconButton icon={revealed ? EyeOff : Eye} label={revealed ? 'Hide code' : 'Reveal code'} size="sm" onClick={onToggle} className="h-7 w-7" />
      {onCopy && (
        <button type="button" onClick={onCopy} aria-label="Copy code" className="flex h-7 cursor-pointer items-center justify-center gap-1 rounded-[6px] px-1.5 text-ink-3 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
          {copied ? <><Check size={15} className="text-success-600" aria-hidden="true" /><span className="text-[11px] font-semibold text-success-700">Copied</span></> : <Copy size={15} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

function SearchBox({ id, value, onChange, placeholder }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <label htmlFor={id} className="sr-only">Search</label>
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
      <input id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cn(FIELD.input, 'pl-9')} />
    </div>
  );
}

function Pager({ page, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total <= PAGE_SIZE) return null;
  return (
    <CardFooter>
      <span className="tabular-nums">{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
      <div className="flex items-center gap-2">
        <IconButton icon={ChevronLeft} label="Previous page" variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)} />
        <span className="tabular-nums">{page} / {pages}</span>
        <IconButton icon={ChevronRight} label="Next page" variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </div>
    </CardFooter>
  );
}

function SecurityNote() {
  return (
    <div role="note">
      <Callout tone="neutral" icon={ShieldAlert}>
        Codes unlock employee accounts. Share them only with the verified employee.
      </Callout>
    </div>
  );
}

const ENV = 'rounded-[4px] border border-line bg-subtle px-1 font-mono text-xs text-ink-2';

function sendsCodePill(v) {
  if (v === true) return <Pill tone="success">Sends override code</Pill>;
  if (v === 'login only') return <Pill tone="warning">Code: login only</Pill>;
  return <Pill tone="neutral">No override code</Pill>;
}

function deliveryPill(d) {
  const ok = Number(d.delivered) || 0;
  const bad = Number(d.failed) || 0;
  const total = ok + bad;
  if (bad > 0 && ok === 0) return <Pill tone="danger" title={d.error || undefined}>Failed{total > 1 ? ` 0/${total}` : ''}</Pill>;
  if (bad > 0) return <Pill tone="warning" title={d.error || undefined}>Delivered {ok}/{total}</Pill>;
  if (ok > 0) return <Pill tone="success">Delivered {ok}/{total}</Pill>;
  return <Pill tone="neutral" title={d.error || undefined}>Not sent{d.error ? '' : ' — not configured'}</Pill>;
}

function codeStatus(expiresAt, now) {
  const t = new Date(expiresAt).getTime();
  if (!expiresAt || isNaN(t)) return <Pill tone="brand">Active</Pill>;
  if (t <= now) return <Pill tone="neutral">Expired</Pill>;
  if (t - now < 5 * 60000) return <Pill tone="warning">Expiring soon</Pill>;
  return <Pill tone="success">Active</Pill>;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function AdminTelegram() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('active');
  const [now, setNow] = useState(() => Date.now());
  const [revealed, setRevealed] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [histQuery, setHistQuery] = useState('');
  const [histPage, setHistPage] = useState(1);
  const [alertQuery, setAlertQuery] = useState('');
  const [alertEvent, setAlertEvent] = useState('');
  const [alertPage, setAlertPage] = useState(1);

  const fetchData = useCallback(async () => {
    try {
      const res = await api.get('/security/telegram');
      setData(res || {});
      setError('');
    } catch (err) {
      setError(err?.message || 'Failed to load Telegram data');
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    fetchData();
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, [fetchData]);

  useEffect(() => {
    if (!confirmOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !testing) setConfirmOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmOpen, testing]);

  const refresh = () => { setLoading(true); fetchData(); };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await api.post('/security/telegram/test', {});
      setTestResult({ ok: true, text: res?.message || 'Test message sent.' });
    } catch (err) {
      setTestResult({ ok: false, text: err?.message || 'Failed to send test message.' });
    } finally {
      setTesting(false);
      setConfirmOpen(false);
      fetchData();
    }
  };

  const toggleReveal = (key) => setRevealed((r) => ({ ...r, [key]: !r[key] }));
  const copy = async (key, code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? '' : k)), 1500);
    } catch {
      setTestResult({ ok: false, text: 'Could not copy to clipboard.' });
    }
  };

  const config = data?.config || {};
  const features = useMemo(() => data?.features || [], [data]);
  const activeCodes = useMemo(() => data?.activeCodes || [], [data]);
  const codeHistory = useMemo(() => data?.codeHistory || [], [data]);
  const deliveries = useMemo(() => data?.deliveries || [], [data]);
  const chatCount = Number(config.chatCount) || 0;

  const eventLabels = useMemo(() => Object.fromEntries(features.map((f) => [f.event, f.title])), [features]);
  const eventOptions = useMemo(() => {
    const set = new Set([...features.map((f) => f.event), ...deliveries.map((d) => d.event_type)].filter(Boolean));
    return [...set];
  }, [features, deliveries]);

  const filteredHistory = useMemo(() => {
    const q = histQuery.trim().toLowerCase();
    if (!q) return codeHistory;
    return codeHistory.filter((h) => [h.full_name, h.employee_id, h.reason].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [codeHistory, histQuery]);

  const filteredAlerts = useMemo(() => {
    const q = alertQuery.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (alertEvent && d.event_type !== alertEvent) return false;
      if (!q) return true;
      return [d.employee_name, d.employee_code, d.employee_email, d.reason, d.event_type, eventLabels[d.event_type]]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [deliveries, alertQuery, alertEvent, eventLabels]);

  const histRows = filteredHistory.slice((histPage - 1) * PAGE_SIZE, histPage * PAGE_SIZE);
  const alertRows = filteredAlerts.slice((alertPage - 1) * PAGE_SIZE, alertPage * PAGE_SIZE);


  const stats = [
    { label: 'Active codes now', value: activeCodes.length, icon: KeyRound, tone: 'brand', note: 'Unexpired override codes' },
    { label: 'Codes issued', value: codeHistory.length, icon: History, tone: 'navy', note: 'From the lockout log' },
    { label: 'Telegram alerts sent', value: deliveries.filter((d) => !d.is_test).length, icon: Send, tone: 'success', note: 'Excluding test messages' },
    { label: 'Failed deliveries', value: deliveries.filter((d) => Number(d.failed) > 0).length, icon: XCircle, tone: 'danger', note: 'At least one chat failed' }
  ];

  const status = !config.configured
    ? { tone: 'danger', label: 'Not configured', icon: XCircle, tile: 'bg-danger-50 text-danger-700' }
    : config.verified
      ? { tone: 'success', label: 'Connected', icon: CheckCircle2, tile: 'bg-success-50 text-success-700' }
      : { tone: 'warning', label: 'Not verified', icon: AlertTriangle, tile: 'bg-warning-50 text-warning-700' };
  const StatusIcon = status.icon;

  const tabCounts = { active: activeCodes.length, history: codeHistory.length, alerts: deliveries.length, features: features.length };

  const activeTab = TABS.find((t) => t.key === tab) || TABS[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Telegram bot"
        title="Telegram & override codes"
        description="Security alerts and account-unlock codes sent to admins via the Telegram bot."
        actions={(
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={refresh} disabled={loading} className={cn('w-full sm:w-auto', loading && '[&>svg]:animate-spin')}>
              Refresh
            </Button>
            <Button icon={Send} onClick={() => { setTestResult(null); setConfirmOpen(true); }} disabled={loading || !config.configured} className="w-full sm:w-auto">
              Send test message
            </Button>
          </>
        )}
      />

      {testResult && (
        <Callout
          tone={testResult.ok ? 'success' : 'danger'}
          icon={testResult.ok ? CheckCircle2 : XCircle}
          action={<IconButton icon={X} label="Dismiss" size="sm" onClick={() => setTestResult(null)} className="-my-1 text-current hover:bg-black/5" />}
        >
          <span className="break-words">{testResult.text}</span>
        </Callout>
      )}

      {error && !loading ? (
        <Card role="alert">
          <EmptyState
            icon={AlertTriangle}
            title="Could not load Telegram data"
            description={error}
            action={<Button icon={RefreshCw} onClick={refresh}>Retry</Button>}
          />
        </Card>
      ) : (
        <>
          {/* Bot status */}
          <Card aria-label="Bot status">
            {loading && !data ? (
              <CardBody><Skeleton className="h-14 w-full" /></CardBody>
            ) : (
              <CardBody className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', status.tile)}><StatusIcon size={18} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-[15px] font-semibold leading-6 text-ink">Bot status</h2>
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </div>
                    {!config.configured ? (
                      <p className="mt-1 text-[13px] leading-6 text-ink-3">
                        Telegram is not set up. Set <code className={ENV}>TELEGRAM_BOT_TOKEN</code> and <code className={ENV}>TELEGRAM_ADMIN_CHAT_IDS</code> in <code className={ENV}>server/.env</code>, then restart the server.
                      </p>
                    ) : config.verified ? (
                      <p className="mt-1 text-[13px] text-ink-3">Alerts and codes are delivered to the admin chats.</p>
                    ) : (
                      <p className="mt-1 break-words text-[13px] text-warning-700">{config.error || 'The bot token could not be verified with Telegram.'}</p>
                    )}
                  </div>
                </div>
                <DescriptionList
                  columns={2}
                  className="shrink-0 grid-cols-2 rounded-lg border border-line bg-subtle px-4 py-3 lg:min-w-[280px]"
                  items={[
                    { label: 'Bot', value: config.botUsername ? <span className="font-mono text-[13px]">@{config.botUsername}</span> : '—' },
                    { label: 'Admin chats', value: <span className="tabular-nums">{chatCount}</span> }
                  ]}
                />
              </CardBody>
            )}
          </Card>

          {/* Stats */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Telegram summary">
            {stats.map((c) => (
              <StatCard key={c.label} label={c.label} value={c.value} icon={c.icon} tone={c.tone} hint={c.note} loading={loading && !data} />
            ))}
          </section>

          {/* Tabs */}
          <div className="flex flex-wrap gap-0.5 rounded-control bg-muted p-0.5 sm:inline-flex sm:self-start" role="tablist" aria-label="Telegram views">
            {TABS.map((t) => {
              const on = tab === t.key;
              const Icon = t.icon;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => setTab(t.key)}
                  className={cn(
                    'inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 sm:flex-none',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                    on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                  )}>
                  <Icon size={14} aria-hidden="true" /> {t.label}
                  {data && <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{tabCounts[t.key]}</span>}
                </button>
              );
            })}
          </div>

          {(tab === 'active' || tab === 'history') && <SecurityNote />}

          <Card role="tabpanel">
            <CardHeader
              icon={activeTab.icon}
              title={activeTab.label}
              badge={data ? <Badge tone="neutral" size="xs">{tabCounts[activeTab.key]}</Badge> : null}
            />
            {loading && !data ? <ListSkeleton /> : (
              <>
                {tab === 'active' && (
                  activeCodes.length === 0 ? (
                    <EmptyState icon={KeyRound} title="No active override codes" description="Codes appear here while they are valid." />
                  ) : (
                    <>
                      <div className="hidden lg:block">
                        <Table caption="Active override codes">
                          <THead><tr><TH>Employee</TH><TH>Code</TH><TH>Expires</TH><TH>Status</TH></tr></THead>
                          <tbody>
                            {activeCodes.map((c) => {
                              const k = `a${c.id}`;
                              return (
                                <TR key={k}>
                                  <TD><Employee name={c.full_name} code={c.employee_id} sub={c.role} /></TD>
                                  <TD><CodeCell code={c.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} copied={copiedKey === k} onCopy={() => copy(k, c.override_code)} /></TD>
                                  <TD><p className="font-medium text-ink">{relativeTime(c.override_code_expires_at, now) || '—'}</p><p className="text-xs text-ink-3">{formatISTDateTime(c.override_code_expires_at)}</p></TD>
                                  <TD>{codeStatus(c.override_code_expires_at, now)}</TD>
                                </TR>
                              );
                            })}
                          </tbody>
                        </Table>
                      </div>
                      <ul className="divide-y divide-line lg:hidden">
                        {activeCodes.map((c) => {
                          const k = `a${c.id}`;
                          return (
                            <li key={k} className="space-y-2.5 px-5 py-3">
                              <div className="flex items-start justify-between gap-3"><Employee name={c.full_name} code={c.employee_id} sub={c.role} />{codeStatus(c.override_code_expires_at, now)}</div>
                              <CodeCell code={c.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} copied={copiedKey === k} onCopy={() => copy(k, c.override_code)} />
                              <p className="text-xs text-ink-3">Expires {relativeTime(c.override_code_expires_at, now)} · {formatISTDateTime(c.override_code_expires_at)}</p>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )
                )}

                {tab === 'history' && (
                  <>
                    <Toolbar>
                      <SearchBox id="tg-hist-search" value={histQuery} onChange={(v) => { setHistQuery(v); setHistPage(1); }} placeholder="Search name, ID or reason" />
                    </Toolbar>
                    {filteredHistory.length === 0 ? (
                      <EmptyState icon={History} title={codeHistory.length ? 'No matching codes' : 'No codes issued yet'} description={codeHistory.length ? 'Try a different search.' : 'Codes generated on lockout appear here.'} />
                    ) : (
                      <>
                        <div className="hidden lg:block">
                          <Table className="table-fixed" caption="Override code history">
                            <THead><tr><TH className="w-48">When</TH><TH className="w-60">Employee</TH><TH className="w-44">Code</TH><TH>Reason</TH></tr></THead>
                            <tbody>
                              {histRows.map((h) => {
                                const k = `h${h.id}`;
                                return (
                                  <TR key={k}>
                                    <TD className="text-[13px] text-ink-3 tabular-nums">{formatISTDateTime(h.created_at)}</TD>
                                    <TD><Employee name={h.full_name} code={h.employee_id} sub={h.role} /></TD>
                                    <TD><CodeCell code={h.generated_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} /></TD>
                                    <TD><p className="truncate" title={h.reason || ''}>{h.reason || '—'}</p></TD>
                                  </TR>
                                );
                              })}
                            </tbody>
                          </Table>
                        </div>
                        <ul className="divide-y divide-line lg:hidden">
                          {histRows.map((h) => {
                            const k = `h${h.id}`;
                            return (
                              <li key={k} className="space-y-2 px-5 py-3">
                                <div className="flex items-start justify-between gap-3"><Employee name={h.full_name} code={h.employee_id} sub={h.role} /><span className="shrink-0 text-xs text-ink-3">{formatISTDateTime(h.created_at)}</span></div>
                                <CodeCell code={h.generated_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} />
                                {h.reason && <p className="line-clamp-2 text-[13px] text-ink-2" title={h.reason}>{h.reason}</p>}
                              </li>
                            );
                          })}
                        </ul>
                        <Pager page={histPage} total={filteredHistory.length} onPage={setHistPage} />
                      </>
                    )}
                  </>
                )}

                {tab === 'alerts' && (
                  <>
                    <Toolbar className="flex-col items-stretch sm:flex-row sm:items-center">
                      <div className="w-full sm:w-56">
                        <label htmlFor="tg-event" className="sr-only">Event type</label>
                        <select id="tg-event" value={alertEvent} onChange={(e) => { setAlertEvent(e.target.value); setAlertPage(1); }} className={FIELD.select}>
                          <option value="">All events</option>
                          {eventOptions.map((ev) => <option key={ev} value={ev}>{eventLabels[ev] || ev}</option>)}
                        </select>
                      </div>
                      <SearchBox id="tg-alert-search" value={alertQuery} onChange={(v) => { setAlertQuery(v); setAlertPage(1); }} placeholder="Search employee, email or reason" />
                    </Toolbar>
                    {filteredAlerts.length === 0 ? (
                      <EmptyState icon={BellRing} title={deliveries.length ? 'No matching alerts' : 'No Telegram alerts logged yet'} description={deliveries.length ? 'Try a different filter or search.' : 'Delivery logging has just started. New security alerts sent to Telegram will appear here from now on.'} />
                    ) : (
                      <>
                        <div className="hidden xl:block">
                          <Table className="table-fixed" caption="Telegram alert deliveries">
                            <THead><tr><TH className="w-40">When</TH><TH className="w-48">Event</TH><TH className="w-56">Employee</TH><TH>Reason</TH><TH className="w-40">Code</TH><TH className="w-36">Delivery</TH></tr></THead>
                            <tbody>
                              {alertRows.map((d) => {
                                const k = `d${d.id}`;
                                return (
                                  <TR key={k}>
                                    <TD className="text-[13px] text-ink-3 tabular-nums">{formatISTDateTime(d.created_at)}</TD>
                                    <TD><div className="flex flex-wrap gap-1"><Badge tone="brand">{eventLabels[d.event_type] || d.event_type || '—'}</Badge>{d.is_test ? <Badge tone="neutral">Test</Badge> : null}</div></TD>
                                    <TD><Employee name={d.employee_name} code={d.employee_code} sub={d.employee_email} /></TD>
                                    <TD><p className="truncate" title={d.reason || ''}>{d.reason || '—'}</p></TD>
                                    <TD><CodeCell code={d.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} /></TD>
                                    <TD>{deliveryPill(d)}</TD>
                                  </TR>
                                );
                              })}
                            </tbody>
                          </Table>
                        </div>
                        <ul className="divide-y divide-line xl:hidden">
                          {alertRows.map((d) => {
                            const k = `d${d.id}`;
                            return (
                              <li key={k} className="space-y-2.5 px-5 py-3">
                                <div className="flex flex-wrap items-center gap-1.5"><Badge tone="brand">{eventLabels[d.event_type] || d.event_type || '—'}</Badge>{d.is_test ? <Badge tone="neutral">Test</Badge> : null}{deliveryPill(d)}</div>
                                <div className="flex items-start justify-between gap-3"><Employee name={d.employee_name} code={d.employee_code} sub={d.employee_email} /><span className="shrink-0 text-xs text-ink-3">{formatISTDateTime(d.created_at)}</span></div>
                                {d.reason && <p className="line-clamp-2 text-[13px] text-ink-2" title={d.reason}>{d.reason}</p>}
                                {d.override_code && <CodeCell code={d.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} />}
                              </li>
                            );
                          })}
                        </ul>
                        <Pager page={alertPage} total={filteredAlerts.length} onPage={setAlertPage} />
                      </>
                    )}
                  </>
                )}

                {tab === 'features' && (
                  features.length === 0 ? (
                    <EmptyState icon={Bot} title="No bot features listed" />
                  ) : (
                    <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
                      {features.map((f) => (
                        <article key={f.event} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
                          <div className="flex items-start gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500"><Send size={15} aria-hidden="true" /></span>
                            <div className="min-w-0">
                              <h3 className="font-display text-sm font-semibold text-ink">{f.title}</h3>
                              <div className="mt-1"><Chip mono>{f.event}</Chip></div>
                            </div>
                          </div>
                          {f.trigger && <p className="text-[13px] leading-5 text-ink-3">{f.trigger}</p>}
                          <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                            {sendsCodePill(f.sendsCode)}
                            {f.source && <Chip>{f.source}</Chip>}
                          </div>
                        </article>
                      ))}
                    </div>
                  )
                )}
              </>
            )}
          </Card>
        </>
      )}

      {confirmOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onClick={() => { if (!testing) setConfirmOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="tg-test-title" onClick={(e) => e.stopPropagation()} className="shm-menu flex w-full max-w-md flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:rounded-card">
            <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500"><Send size={18} aria-hidden="true" /></span>
                <div className="min-w-0">
                  <h2 id="tg-test-title" className="font-display text-base font-semibold leading-6 text-ink">Send test message</h2>
                  <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Checks the bot can reach the admin chats.</p>
                </div>
              </div>
              <IconButton icon={X} label="Close" size="sm" onClick={() => setConfirmOpen(false)} disabled={testing} />
            </div>
            <div className="space-y-4 px-5 py-4">
              <p className="text-sm text-ink-2">
                Sends a test message to {chatCount} admin chat{chatCount === 1 ? '' : 's'}.
              </p>
              <DescriptionList
                columns={2}
                className="rounded-lg border border-line bg-subtle px-4 py-3"
                items={[
                  { label: 'Bot', value: config.botUsername ? `@${config.botUsername}` : '—' },
                  { label: 'Admin chats', value: chatCount }
                ]}
              />
            </div>
            <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={testing}>Cancel</Button>
              <Button onClick={sendTest} disabled={testing} icon={testing ? Loader2 : Send} className={testing ? '[&>svg]:animate-spin' : ''}>
                Send test
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
