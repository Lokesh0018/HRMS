import { useEffect, useState } from 'react';
import { BellRing, BellOff, Send, CheckCircle2, AlertTriangle, Smartphone } from 'lucide-react';
import { enablePush, disablePush, pushStatus, sendTestPush } from '../../utils/push';
import { Card, CardHeader, CardBody, Button, Badge, Callout, Skeleton } from '../ui';

/** Settings card: turn push alerts on/off for THIS browser and send a test. No notification history. */
export default function NotificationSettingsCard() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  const refresh = () => pushStatus().then(setStatus).catch(() => setStatus({ supported: false }));
  useEffect(() => { refresh(); }, []);

  const run = async (kind, fn, okText) => {
    setBusy(kind); setMsg(null);
    try { const r = await fn(); setMsg({ ok: true, text: r?.message || okText }); }
    catch (err) { setMsg({ ok: false, text: err.message || 'Something went wrong.' }); }
    finally { setBusy(''); refresh(); }
  };

  const on = status?.thisDevice && status?.permission === 'granted';
  const blocked = status?.permission === 'denied';

  return (
    <Card>
      <CardHeader
        icon={on ? BellRing : BellOff}
        title="Notifications on this device"
        description="Instant alerts for requests, approvals, tasks and payslips — even when HRMS is closed."
        badge={status && status.supported ? (
          <Badge tone={on ? 'success' : blocked ? 'danger' : 'neutral'} dot>
            {on ? 'On' : blocked ? 'Blocked' : 'Off'}
          </Badge>
        ) : null}
      />
      <CardBody className="flex flex-col gap-4">
        {!status ? (
          <Skeleton className="h-10 w-full" />
        ) : !status.supported ? (
          <Callout tone="neutral" icon={Smartphone}>
            This browser doesn’t support push notifications. On iPhone/iPad, add HRMS to the Home Screen first (Share → Add to Home Screen), then open it from there.
          </Callout>
        ) : (
          <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  {on ? 'On for this device.' : blocked ? 'Blocked in this browser’s site settings.' : 'Off for this device.'}
                </p>
                <p className="mt-0.5 text-[13px] text-ink-3">
                  {status.devices} device{status.devices === 1 ? '' : 's'} registered to your account
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
                {on ? (
                  <>
                    <Button variant="secondary" disabled={Boolean(busy)} loading={busy === 'test'} icon={Send} onClick={() => run('test', sendTestPush, 'Test sent.')}>
                      Send test notification
                    </Button>
                    <Button variant="danger-soft" disabled={Boolean(busy)} loading={busy === 'off'} icon={BellOff} onClick={() => run('off', () => disablePush(), 'Turned off on this device.')}>
                      Turn off on this device
                    </Button>
                  </>
                ) : !blocked && (
                  <Button variant="primary" disabled={Boolean(busy)} loading={busy === 'on'} icon={BellRing} onClick={() => run('on', enablePush, 'Notifications enabled on this device.')}>
                    Enable notifications
                  </Button>
                )}
              </div>
            </div>
            {blocked && (
              <p className="text-[13px] leading-5 text-ink-3">To turn them on, allow notifications for this site in the browser’s address-bar site settings, then reload.</p>
            )}
            {status.configured === false && (
              <Callout tone="warning" icon={AlertTriangle}>Push isn’t configured on the server yet (VAPID keys missing); in-app alerts still work.</Callout>
            )}
          </>
        )}
        {msg && (
          <Callout tone={msg.ok ? 'success' : 'danger'} icon={msg.ok ? CheckCircle2 : AlertTriangle}>{msg.text}</Callout>
        )}
      </CardBody>
    </Card>
  );
}
