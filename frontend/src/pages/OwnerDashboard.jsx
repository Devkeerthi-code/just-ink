import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Bell, BellOff, CheckCircle2, Clock, FileDown, Flame, IndianRupee, Inbox, ListOrdered, LogOut, Printer,
  RefreshCw, RotateCcw, Search, Send, Usb, Wifi, XCircle,
} from 'lucide-react';
import { api, dateTimeOf, errorText, LABELS, owner, rupees, timeOf } from '../api';
import { Logo } from '../components/Layout';
import { BurnBadge, Dialog, Notice, OfflineBar, Spinner, StatusBadge, useToast } from '../components/ui';
import '../styles/owner.css';

const FILTERS = [
  { key: 'active', label: 'Active', test: (o) => ['WAITING_IN_QUEUE', 'READY_TO_PRINT', 'PRINTING', 'PRINT_FAILED'].includes(o.status) },
  { key: 'waiting', label: 'Waiting', test: (o) => ['WAITING_IN_QUEUE', 'READY_TO_PRINT'].includes(o.status) },
  { key: 'printing', label: 'Printing', test: (o) => o.status === 'PRINTING' },
  { key: 'failed', label: 'Failed', test: (o) => o.status === 'PRINT_FAILED' },
  { key: 'done', label: 'Done', test: (o) => o.status === 'COMPLETED' },
  { key: 'issues', label: 'Refunds & expired', test: (o) => o.status === 'EXPIRED' || o.refundNeeded },
  { key: 'all', label: 'All', test: () => true },
];
const FAIL_REASONS = [['PAPER_JAM', 'Paper jam'], ['OUT_OF_PAPER', 'Out of paper'], ['OUT_OF_TONER', 'Out of toner'], ['OTHER', 'Other']];

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    o.start(); o.stop(ctx.currentTime + 0.45);
  } catch { /* sound is optional */ }
}

function useAuthedApi() {
  const navigate = useNavigate();
  const toast = useToast();
  return useCallback(async (method, url, data, extra = {}) => {
    try {
      return (await api.request({ method, url, data, headers: owner.headers(), ...extra })).data;
    } catch (e) {
      if (e.response?.status === 401) {
        owner.clear();
        toast('Your session ended. Please log in again.', 'info');
        navigate('/owner/login', { replace: true });
      }
      throw e;
    }
  }, [navigate, toast]);
}

function Stat({ label, value, Icon, tone }) {
  return (
    <div className={`stat stat-${tone}`}>
      <span className="stat-label"><Icon size={16} aria-hidden="true" />{label}</span>
      <strong className="mono">{value}</strong>
    </div>
  );
}

function JobRow({ o, mode, directWifi, busy, onAction, onConfirm, onFail, onPdf }) {
  const s = o.settings || {};
  const canPdf = !['BURN_AFTER_PRINT_COMPLETED', 'EXPIRED', 'BURNING_DOCUMENT', 'PRINT_COMPLETED'].includes(o.documentStatus);
  let main = null;
  if (o.status === 'WAITING_IN_QUEUE') {
    const wifi = mode === 'WIFI';
    main = (
      <button type="button" className="btn" disabled={busy} onClick={() => onAction(o, wifi ? 'wifi-print' : 'start-print')}>
        {busy ? <Spinner label="Working" /> : wifi ? <Wifi size={18} aria-hidden="true" /> : <Printer size={18} aria-hidden="true" />}
        {wifi ? (directWifi ? 'Print via Wi-Fi' : 'Send via Wi-Fi') : 'Print'}
      </button>
    );
  } else if (o.status === 'READY_TO_PRINT') {
    main = <span className="job-waiting"><Spinner label="Waiting for agent" />Waiting for print agent</span>;
  } else if (o.status === 'PRINTING') {
    main = (
      <button type="button" className="btn btn-success" disabled={busy} onClick={() => onConfirm(o)}>
        <Flame size={18} aria-hidden="true" />Confirm printed &amp; burn
      </button>
    );
  } else if (o.status === 'PRINT_FAILED') {
    main = (
      <button type="button" className="btn btn-violet" disabled={busy} onClick={() => onAction(o, 'retry')}>
        <RotateCcw size={18} aria-hidden="true" />Retry
      </button>
    );
  }
  return (
    <li className={`job ${o.status === 'PRINTING' ? 'is-printing' : ''} ${o.status === 'PRINT_FAILED' ? 'is-failed' : ''}`}>
      <div className="job-main">
        <div className="job-id">
          <strong className="mono">{o.orderId}</strong>
          <span className="muted">Paid {o.paidAt ? timeOf(o.paidAt) : '–'}{o.amountPaid != null && ` · ${rupees(o.amountPaid)}`}</span>
        </div>
        <ul className="job-chips" aria-label="Print settings">
          <li><strong>{o.pageCount}</strong> {o.pageCount === 1 ? 'page' : 'pages'}</li>
          <li><strong>{s.copies ?? '–'}</strong> {s.copies === 1 ? 'copy' : 'copies'}</li>
          <li className={s.colorMode === 'COLOR' ? 'chip-colour' : ''}>{LABELS.colorMode[s.colorMode] || '–'}</li>
          <li>{LABELS.sides[s.sides] || '–'}</li>
          <li>{s.paperSize || '–'}</li>
        </ul>
        <div className="job-badges">
          <StatusBadge status={o.status} />
          <BurnBadge documentStatus={o.documentStatus} />
          {o.needsConfirmation && <span className="badge badge-warning"><Clock aria-hidden="true" />Needs confirmation</span>}
          {o.refundNeeded && <span className="badge badge-danger"><IndianRupee aria-hidden="true" />Refund needed{o.refundAmount ? ` ${rupees(o.refundAmount)}` : ''}</span>}
          {o.status === 'EXPIRED' && o.paidAt && <span className="badge badge-danger"><AlertTriangle aria-hidden="true" />Expired, refund at counter</span>}
          {o.releaseMode && o.status === 'READY_TO_PRINT' && <span className="badge">{o.releaseMode === 'WIFI' ? <Wifi aria-hidden="true" /> : <Usb aria-hidden="true" />}Via agent</span>}
        </div>
        {o.failReason && o.status === 'PRINT_FAILED' && <p className="job-fail"><XCircle size={16} aria-hidden="true" />{o.failReason}</p>}
        {o.burnedAt && <p className="job-note muted">File deleted {dateTimeOf(o.burnedAt)}</p>}
      </div>
      <div className="job-actions">
        {main}
        <div className="job-secondary">
          {['READY_TO_PRINT', 'PRINTING'].includes(o.status) && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onFail(o)}><AlertTriangle size={16} aria-hidden="true" />Report fail</button>
          )}
          {o.status === 'PRINT_FAILED' && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onConfirm(o)}>Printed anyway</button>
          )}
          {canPdf && o.paidAt && !['COMPLETED', 'EXPIRED'].includes(o.status) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPdf(o)}><FileDown size={16} aria-hidden="true" />Fallback PDF</button>
          )}
        </div>
      </div>
    </li>
  );
}

function PrinterPanel({ call, agent, onMode }) {
  const toast = useToast();
  const [s, setS] = useState(null);
  const [form, setForm] = useState({ mode: 'USB', ip: '', port: 9100, autoPrint: false });
  const [saving, setSaving] = useState(false);
  const [ping, setPing] = useState(null);

  useEffect(() => {
    call('get', '/employee/printer/settings').then((d) => { setS(d); onMode(d.mode); setForm({ mode: d.mode, ip: d.ip || '', port: d.port || 9100, autoPrint: !!d.autoPrint }); }).catch(() => {});
  }, [call]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (next = form) => {
    setSaving(true);
    try {
      const d = await call('put', '/employee/printer/settings', { ...next, port: Number(next.port) });
      setS(d);
      onMode(d.mode);
      toast('Printer settings saved.', 'success');
      return true;
    } catch (e) {
      toast(errorText(e), 'error');
      return false;
    } finally { setSaving(false); }
  };
  const test = async () => {
    setPing({ busy: true });
    try {
      const d = await call('post', '/employee/printer/ping-wifi', { ip: form.ip, port: Number(form.port) });
      setPing(d);
    } catch (e) { setPing({ ok: false, error: errorText(e) }); }
  };
  const toggleAuto = async () => {
    const next = { ...form, autoPrint: !form.autoPrint };
    if (await save(next)) setForm(next);
  };
  const dirty = s && (form.mode !== s.mode || form.ip !== (s.ip || '') || Number(form.port) !== s.port);

  return (
    <section className="side-card" aria-labelledby="printer-h">
      <div className="side-head">
        <h2 id="printer-h">Printer</h2>
        <span className={`badge ${agent.online ? 'badge-success' : 'badge-danger'}`}>
          {agent.online ? <CheckCircle2 aria-hidden="true" /> : <XCircle aria-hidden="true" />}Agent {agent.online ? 'online' : 'offline'}
        </span>
      </div>
      <p className="muted side-small">{agent.lastSeenAt ? `Agent last seen ${dateTimeOf(agent.lastSeenAt)}` : 'The print agent has not connected since the server started.'}</p>
      {!s ? <div className="skeleton" style={{ height: 180 }} /> : (
        <>
          <div className="segmented" role="radiogroup" aria-label="Connection mode">
            {[['WIFI', 'Wi-Fi', Wifi], ['USB', 'USB', Usb]].map(([v, label, I]) => (
              <button key={v} type="button" role="radio" aria-checked={form.mode === v} onClick={() => setForm((f) => ({ ...f, mode: v }))}>
                <I size={18} aria-hidden="true" />{label}
              </button>
            ))}
          </div>
          {form.mode === 'WIFI' ? (
            <>
              <div className="ip-row">
                <div className="field"><label htmlFor="ip">Printer IP</label><input id="ip" className="input mono" inputMode="decimal" placeholder="192.168.1.50" value={form.ip} onChange={(e) => setForm((f) => ({ ...f, ip: e.target.value.trim() }))} /></div>
                <div className="field port"><label htmlFor="port">Port</label>
                  <select id="port" className="input mono" value={form.port} onChange={(e) => setForm((f) => ({ ...f, port: Number(e.target.value) }))}>
                    <option value={9100}>9100</option><option value={631}>631</option>
                  </select>
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={test} disabled={!form.ip || ping?.busy}>
                {ping?.busy ? <Spinner label="Testing" /> : <RefreshCw size={16} aria-hidden="true" />}Test connection
              </button>
              {ping && !ping.busy && (ping.ok
                ? <Notice tone="success">Printer answered in {ping.ms} ms.</Notice>
                : <Notice tone="danger">No answer: {ping.error}</Notice>)}
              <p className="side-small muted">Wi-Fi printing sends the PDF straight to port 9100, so it only works on printers that read PDF directly. If pages come out as gibberish or nothing prints, switch to USB mode.</p>
              {!s.directWifi && <Notice tone="info">This server cannot reach your shop network, so Wi-Fi jobs are handed to the print agent, which sends them over your LAN.</Notice>}
            </>
          ) : (
            <p className="side-small muted">USB jobs are printed by the JustInk agent on the shop PC with SumatraPDF. Keep it running.</p>
          )}
          {dirty && <button type="button" className="btn btn-sm" onClick={() => save()} disabled={saving}>{saving && <Spinner label="Saving" />}Save printer settings</button>}
          <div className="switch-row">
            <div><strong id="auto-l">Auto-print</strong><p className="side-small muted" id="auto-d">The agent prints new paid orders without waiting for you.</p></div>
            <button type="button" role="switch" className="switch" aria-checked={form.autoPrint} aria-labelledby="auto-l" aria-describedby="auto-d" onClick={toggleAuto} disabled={saving}><span /></button>
          </div>
        </>
      )}
    </section>
  );
}

function PricingPanel({ call }) {
  const toast = useToast();
  const [rates, setRates] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { call('get', '/admin/pricing').then((d) => setRates(d.rates)).catch(() => {}); }, [call]);
  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const d = await call('put', '/admin/pricing', { rates });
      setRates(d.rates);
      toast('Prices updated. New orders use them right away.', 'success');
    } catch (err) { toast(errorText(err), 'error'); } finally { setSaving(false); }
  };
  const fields = [['BW_SINGLE', 'B&W, single-sided'], ['BW_DOUBLE', 'B&W, double-sided'], ['COLOR_SINGLE', 'Colour, single-sided'], ['COLOR_DOUBLE', 'Colour, double-sided']];
  return (
    <section className="side-card" aria-labelledby="pricing-h">
      <div className="side-head"><h2 id="pricing-h">Prices</h2><span className="muted side-small">₹ per printed side</span></div>
      {!rates ? <div className="skeleton" style={{ height: 160 }} /> : (
        <form onSubmit={save} className="price-form">
          {fields.map(([k, label]) => (
            <div key={k} className="price-field">
              <label htmlFor={`rate-${k}`}>{label}</label>
              <div className="price-input"><span aria-hidden="true">₹</span>
                <input id={`rate-${k}`} className="input mono" type="number" min="0" max="1000" step="0.5" required value={rates[k]} onChange={(e) => setRates((r) => ({ ...r, [k]: e.target.value }))} />
              </div>
            </div>
          ))}
          <button className="btn btn-sm" type="submit" disabled={saving}>{saving && <Spinner label="Saving" />}Save prices</button>
        </form>
      )}
    </section>
  );
}

export default function OwnerDashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const call = useAuthedApi();
  const session = owner.get();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState('active');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [fail, setFail] = useState(null);
  const [mode, setMode] = useState('USB');
  const [sound, setSound] = useState(() => localStorage.getItem('justink.sound') === 'on');
  const seen = useRef(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const load = useCallback(async () => {
    try {
      const d = await call('get', '/employee/orders');
      const ids = new Set(d.orders.filter((o) => o.paidAt).map((o) => o.orderId));
      if (seen.current) {
        const fresh = [...ids].filter((id) => !seen.current.has(id));
        if (fresh.length) {
          toast(fresh.length === 1 ? `New paid order ${fresh[0]}` : `${fresh.length} new paid orders`, 'success');
          if (soundRef.current) beep();
        }
      }
      seen.current = ids;
      setData(d);
      setLoadError('');
    } catch (e) {
      setLoadError(errorText(e));
    }
  }, [call, toast]);

  useEffect(() => {
    if (!session) return undefined;
    let t;
    const tick = () => { clearInterval(t); if (document.visibilityState === 'visible') { load(); t = setInterval(load, 5000); } };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const waiting = data?.stats?.waiting || 0;
    document.title = waiting ? `(${waiting}) JustInk dashboard` : 'JustInk dashboard';
    return () => { document.title = 'JustInk · Skip the print queue'; };
  }, [data?.stats?.waiting]);

  const orders = useMemo(() => {
    if (!data) return [];
    const f = FILTERS.find((x) => x.key === filter);
    const q = query.trim().toUpperCase();
    return data.orders.filter((o) => f.test(o) && (!q || o.orderId.includes(q)));
  }, [data, filter, query]);

  if (!session) return <Navigate to="/owner/login" replace />;

  const run = async (o, action, body, message) => {
    setBusyId(o.orderId);
    try {
      const r = await call('post', `/employee/orders/${o.orderId}/${action}`, body);
      toast(message || (r.released ? `${o.orderId} handed to the print agent.` : r.sent ? `${o.orderId} sent to the printer.` : 'Done.'), 'success');
      await load();
      return true;
    } catch (e) {
      toast(errorText(e), 'error');
      await load();
      return false;
    } finally { setBusyId(null); }
  };
  const onAction = (o, action) => run(o, action, undefined, {
    'start-print': `${o.orderId} released to the USB agent.`,
    retry: `${o.orderId} is back in the queue. Press Print when ready.`,
  }[action]);

  const openPdf = async (o) => {
    const w = window.open('', '_blank'); // open now, before the await, so pop-up blockers allow it
    try {
      const blob = await call('get', `/employee/orders/${o.orderId}/document`, undefined, { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      w?.close();
      toast(e.response?.status === 410 ? 'This document has already been burned.' : 'Could not open the PDF.', 'error');
    }
  };

  const logout = () => { owner.clear(); navigate('/owner/login', { replace: true }); };
  const st = data?.stats;
  const counts = data ? Object.fromEntries(FILTERS.map((f) => [f.key, data.orders.filter(f.test).length])) : {};

  return (
    <div className="dash">
      <a href="#jobs" className="skip-link">Skip to jobs</a>
      <header className="dash-top">
        <div className="dash-top-in">
          <Logo />
          <span className="dash-title">Shop dashboard</span>
          <div className="dash-top-end">
            <button type="button" className="icon-btn" onClick={() => { const v = !sound; setSound(v); localStorage.setItem('justink.sound', v ? 'on' : 'off'); if (v) beep(); }}
              aria-pressed={sound} aria-label={sound ? 'Sound on for new orders' : 'Sound off for new orders'} title={sound ? 'Sound on' : 'Sound off'}>
              {sound ? <Bell size={20} /> : <BellOff size={20} />}
            </button>
            <span className="dash-user muted">{session.user?.email}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={logout}><LogOut size={16} aria-hidden="true" />Log out</button>
          </div>
        </div>
      </header>

      <main className="dash-body" id="main">
        {loadError && <Notice tone="danger">{loadError} Retrying every 5 seconds.</Notice>}
        <div className="stats" aria-live="polite">
          {st ? (
            <>
              <Stat label="Paid" value={st.paid} Icon={CheckCircle2} tone="neutral" />
              <Stat label="Waiting" value={st.waiting} Icon={ListOrdered} tone="info" />
              <Stat label="Printing" value={st.printing} Icon={Printer} tone="violet" />
              <Stat label="Burned" value={st.burned} Icon={Flame} tone="success" />
              <Stat label="Failed" value={st.failed} Icon={XCircle} tone="danger" />
              <Stat label="Revenue" value={rupees(st.revenue)} Icon={IndianRupee} tone="dark" />
            </>
          ) : Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 96 }} />)}
        </div>

        <div className="dash-grid">
          <section className="jobs" id="jobs" aria-labelledby="jobs-h">
            <div className="jobs-head">
              <h1 id="jobs-h">Print queue <span className="muted">oldest paid first</span></h1>
              <div className="search">
                <Search size={18} aria-hidden="true" />
                <label htmlFor="q" className="sr-only">Search by order ID</label>
                <input id="q" className="input mono" placeholder="Search order ID" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
            </div>
            <div className="tabs" role="tablist" aria-label="Filter orders">
              {FILTERS.map((f) => (
                <button key={f.key} type="button" role="tab" aria-selected={filter === f.key} className="tab" onClick={() => setFilter(f.key)}>
                  {f.label}{data && <span className="tab-count">{counts[f.key]}</span>}
                </button>
              ))}
            </div>
            {!data ? (
              <div style={{ display: 'grid', gap: 10 }}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 120 }} />)}</div>
            ) : orders.length === 0 ? (
              <div className="empty">
                <Inbox aria-hidden="true" />
                <h3>{query ? 'No order matches that ID' : filter === 'active' ? 'Queue is clear' : 'Nothing here'}</h3>
                <p>{filter === 'active' && !query ? 'New paid orders appear here automatically.' : 'Try another filter.'}</p>
              </div>
            ) : (
              <ul className="job-list">
                {orders.map((o) => (
                  <JobRow key={o.orderId} o={o} mode={mode} directWifi={data.directWifi} busy={busyId === o.orderId}
                    onAction={onAction} onConfirm={setConfirm} onFail={(x) => setFail({ order: x, reason: 'PAPER_JAM', note: '' })} onPdf={openPdf} />
                ))}
              </ul>
            )}
          </section>

          <aside className="side">
            <PrinterPanel call={call} agent={data?.agent || {}} onMode={setMode} />
            {session.user?.role === 'ADMIN' && <PricingPanel call={call} />}
          </aside>
        </div>
      </main>

      <Dialog open={!!confirm} onClose={() => setConfirm(null)} labelledBy="confirm-h">
        <h2 id="confirm-h">Confirm printed &amp; burn?</h2>
        <p className="muted">Only confirm once the paper for <strong className="mono">{confirm?.orderId}</strong> is in your hand. This cannot be undone: the key is destroyed and the file is deleted.</p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>Not yet</button>
          <button type="button" className="btn btn-success" autoFocus onClick={async () => { const o = confirm; setConfirm(null); await run(o, 'complete', undefined, `${o.orderId} printed. File burned.`); }}>
            <Flame size={18} aria-hidden="true" />Yes, burn it
          </button>
        </div>
      </Dialog>

      <Dialog open={!!fail} onClose={() => setFail(null)} labelledBy="fail-h">
        <h2 id="fail-h">What went wrong?</h2>
        <p className="muted">The file stays safe. You can retry once it is fixed.</p>
        <form onSubmit={async (e) => { e.preventDefault(); const f = fail; setFail(null); await run(f.order, 'fail', { reason: f.reason, note: f.note }, `${f.order.orderId} marked as failed.`); }} style={{ display: 'grid', gap: 16 }}>
          <fieldset className="reasons">
            <legend className="sr-only">Reason</legend>
            {FAIL_REASONS.map(([k, label]) => (
              <label key={k} className={`reason ${fail?.reason === k ? 'is-on' : ''}`}>
                <input type="radio" name="reason" value={k} checked={fail?.reason === k} onChange={() => setFail((f) => ({ ...f, reason: k }))} />{label}
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="fail-note">Note (optional)</label>
            <input id="fail-note" className="input" maxLength={200} value={fail?.note || ''} onChange={(e) => setFail((f) => ({ ...f, note: e.target.value }))} />
          </div>
          <div className="dialog-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setFail(null)}>Cancel</button>
            <button type="submit" className="btn btn-danger"><Send size={16} aria-hidden="true" />Report fail</button>
          </div>
        </form>
      </Dialog>
      <OfflineBar />
    </div>
  );
}
