import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Check, Copy, Flame, Search, ShieldCheck } from 'lucide-react';
import { api, cleanOrderId, dateTimeOf, errorText, LABELS, ORDER_ID, rupees, studentOrders, timeOf } from '../api';
import { Notice, StatusBadge, useToast } from '../components/ui';
import '../styles/flow.css';

function Lookup() {
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const latest = studentOrders.current();
  const submit = (e) => {
    e.preventDefault();
    const id = cleanOrderId(value);
    // Only well-formed IDs reach the router.
    if (!ORDER_ID.test(id)) { setError('Order IDs look like JIK- followed by letters and numbers.'); return; }
    navigate(`/track/${id}`);
  };
  return (
    <div className="flow">
      <div className="wrap track-lookup">
        <p className="eyebrow">Track an order</p>
        <h1 className="flow-title">Where’s my print?</h1>
        <form onSubmit={submit} className="lookup-form" noValidate>
          <div className="field">
            <label htmlFor="order-id">Order ID</label>
            <div className="lookup-row">
              <input id="order-id" className="input mono" placeholder="JIK-…" autoComplete="off" spellCheck="false"
                value={value} onChange={(e) => { setValue(e.target.value); setError(''); }}
                aria-invalid={!!error} aria-describedby={error ? 'order-id-err' : undefined} />
              <button className="btn btn-lg" type="submit"><Search size={18} aria-hidden="true" />Track</button>
            </div>
            {error && <p id="order-id-err" className="field-error">{error}</p>}
          </div>
        </form>
        {latest && (
          <Link to={`/track/${latest}`} className="latest-card">
            <span><span className="muted">Your latest order on this device</span><strong className="mono">{latest}</strong></span>
            <ArrowRight size={20} aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}

const STAGES = [
  { key: 'paid', label: 'Paid' },
  { key: 'queue', label: 'In queue' },
  { key: 'printing', label: 'Printing' },
  { key: 'printed', label: 'Printed' },
  { key: 'burned', label: 'Burned' },
];
function stageIndex(o) {
  if (o.burnedAt && o.status === 'COMPLETED') return 5; // every stage done
  if (o.status === 'COMPLETED') return 3;
  if (o.status === 'PRINTING') return 2;
  if (['WAITING_IN_QUEUE', 'READY_TO_PRINT', 'PRINT_FAILED'].includes(o.status)) return 1;
  return o.paidAt ? 0 : -1;
}

function Progress({ order }) {
  const at = stageIndex(order);
  return (
    <ol className="track-line" aria-label="Order progress">
      {STAGES.map((s, i) => {
        const state = i < at ? 'done' : i === at ? 'current' : 'todo';
        return (
          <li key={s.key} className={`tl-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="tl-dot">{state === 'done' ? <Check size={14} aria-hidden="true" /> : null}</span>
            <span className="tl-label">{s.label}</span>
            <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (now)' : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}

function BurnMoment({ at }) {
  return (
    <div className="burn" role="status">
      <div className="burn-art" aria-hidden="true">
        <span className="burn-sheet"><i /><i /><i /></span>
        <Flame className="burn-flame" size={40} />
      </div>
      <div>
        <h2>Your file is gone.</h2>
        <p>The key was destroyed and the file was deleted at <strong>{dateTimeOf(at)}</strong>.</p>
      </div>
    </div>
  );
}

function OrderView({ orderId }) {
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const timer = useRef(null);
  const hasToken = !!studentOrders.token(orderId);

  // Poll every 5 seconds while the tab is visible.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const { data } = await api.get(`/orders/${orderId}`, { headers: studentOrders.headers(orderId) });
        if (!alive) return;
        setOrder(data); setError(''); setStale(false);
      } catch (e) {
        if (!alive) return;
        if (e.response?.status === 404) setError('We could not find that order. Check the ID and try again.');
        else setStale(true);
      }
    };
    const schedule = () => {
      clearInterval(timer.current);
      if (document.visibilityState === 'visible') { load(); timer.current = setInterval(load, 5000); }
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => { alive = false; clearInterval(timer.current); document.removeEventListener('visibilitychange', schedule); };
  }, [orderId]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(orderId); toast('Order ID copied.', 'success'); } catch { toast('Copy failed. Select the ID and copy it by hand.', 'error'); }
  };

  if (error) {
    return (
      <div className="flow"><div className="wrap track-lookup">
        <Notice tone="danger">{error}</Notice>
        <Link to="/track" className="btn btn-ghost btn-lg" style={{ marginTop: 24 }}>Try another ID</Link>
      </div></div>
    );
  }

  const done = order?.status === 'COMPLETED';
  const active = order && ['WAITING_IN_QUEUE', 'READY_TO_PRINT', 'PRINTING', 'PRINT_FAILED'].includes(order.status);
  return (
    <div className="flow">
      <div className="wrap track">
        <p className="eyebrow">Order</p>
        <div className="track-id">
          <h1 className="mono">{orderId}</h1>
          <button type="button" className="icon-btn" onClick={copy} aria-label="Copy order ID"><Copy size={20} /></button>
        </div>

        {!order ? (
          <div className="skeleton" style={{ height: 260, marginTop: 32 }} aria-label="Loading order" />
        ) : (
          <>
            <div className="track-status">
              <StatusBadge status={order.status} />
              <span className="muted">Updated {timeOf(order.updatedAt)}{stale && ' · reconnecting…'}</span>
            </div>

            {order.paidAt && order.status !== 'EXPIRED' && <Progress order={order} />}

            {active && (
              <div className="track-stats">
                <div><span>Orders ahead</span><strong className="mono">{order.ordersAhead}</strong></div>
                <div><span>Estimated wait</span><strong className="mono">~{order.estimatedWaitMinutes} min</strong></div>
              </div>
            )}

            <div className="track-messages">
              {order.status === 'AWAITING_PAYMENT' && (
                <Notice tone="warning">
                  Waiting for payment. The file is deleted at {timeOf(order.expiresAt)} if it is not paid.
                  {hasToken && <> <Link to="/print">Finish paying</Link>.</>}
                </Notice>
              )}
              {order.status === 'WAITING_IN_QUEUE' && <Notice tone="info">You’re in the queue. Keep this page open, or come back to it any time.</Notice>}
              {order.status === 'READY_TO_PRINT' && <Notice tone="info">The shop has sent your file to the printer. It will start any moment.</Notice>}
              {order.status === 'PRINTING' && <Notice tone="success">Printing now. Head to the counter.</Notice>}
              {order.status === 'PRINT_FAILED' && (
                <Notice tone="danger">
                  The print did not come out{order.failReason ? ` (${order.failReason})` : ''}. Your file is safe and the shop will retry it.
                </Notice>
              )}
              {done && !order.burnedAt && <Notice tone="success">Printed. Collect it at the counter. Your file is being burned now.</Notice>}
              {order.status === 'EXPIRED' && (order.expiredAfterPayment
                ? <Notice tone="warning"><strong>Expired, refund at counter.</strong> Your order was not printed in time and the file has been deleted.</Notice>
                : <Notice tone="warning">This upload expired before it was paid, so the file was deleted. <Link to="/print">Upload it again</Link>.</Notice>)}
              {order.refundNeeded && order.status !== 'EXPIRED' && <Notice tone="warning"><strong>Refund needed.</strong> A payment arrived after this order closed. Ask at the counter.</Notice>}
            </div>

            {done && order.burnedAt && <BurnMoment at={order.burnedAt} />}

            {order.filename ? (
              <dl className="track-details">
                <div><dt>File</dt><dd>{order.filename === '[REDACTED_AFTER_PRINT]' ? <span className="muted">Removed after printing</span> : order.filename}</dd></div>
                <div><dt>Pages</dt><dd>{order.pageCount}</dd></div>
                {order.settings && <div><dt>Settings</dt><dd>{LABELS.colorMode[order.settings.colorMode]} · {LABELS.sides[order.settings.sides]} · {order.settings.paperSize} · {order.settings.copies} {order.settings.copies === 1 ? 'copy' : 'copies'}</dd></div>}
                {order.amountPaid != null && <div><dt>Paid</dt><dd className="mono">{rupees(order.amountPaid)}</dd></div>}
                {order.expiresAt && active && <div><dt>Auto-delete if unprinted</dt><dd>{dateTimeOf(order.expiresAt)}</dd></div>}
              </dl>
            ) : (
              <p className="track-private"><ShieldCheck size={18} aria-hidden="true" />File details are shown only on the device that uploaded it.</p>
            )}
            {!active && !done && order.status !== 'AWAITING_PAYMENT' && (
              <Link to="/print" className="btn btn-lg" style={{ marginTop: 32 }}>Print another document <ArrowRight size={18} aria-hidden="true" /></Link>
            )}
            {done && <Link to="/print" className="btn btn-ghost btn-lg" style={{ marginTop: 32 }}>Print another <ArrowRight size={18} aria-hidden="true" /></Link>}
          </>
        )}
      </div>
    </div>
  );
}

export default function Track() {
  const { orderId } = useParams();
  const id = cleanOrderId(orderId);
  if (!orderId) return <Lookup />;
  if (!ORDER_ID.test(id)) return <div className="flow"><div className="wrap track-lookup"><Notice tone="danger">That is not a valid order ID.</Notice><Link to="/track" className="btn btn-ghost btn-lg" style={{ marginTop: 24 }}>Try another ID</Link></div></div>;
  return <OrderView key={id} orderId={id} />;
}
