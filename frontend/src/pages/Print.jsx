import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, Check, CheckCircle2, Clock, FileText, Lock, Minus, Plus, RotateCcw, ShieldCheck, UploadCloud,
} from 'lucide-react';
import { api, errorText, LABELS, rupees, studentOrders } from '../api';
import { Dialog, Notice, Spinner, useToast } from '../components/ui';
import '../styles/flow.css';

const MAX = 25 * 1024 * 1024;
const DEFAULTS = { colorMode: 'BW', sides: 'SINGLE', paperSize: 'A4', copies: 1 };

function useCountdown(expiresAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!expiresAt) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [expiresAt]);
  if (!expiresAt) return null;
  const left = Math.max(0, Date.parse(expiresAt) - now);
  return { left, text: `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` };
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load Razorpay. Check your connection.'));
    document.body.appendChild(s);
  });
}

function Steps({ step }) {
  const items = ['Upload', 'Settings', 'Pay'];
  return (
    <ol className="steps" aria-label="Progress">
      {items.map((label, i) => {
        const state = i < step ? 'done' : i === step ? 'current' : 'todo';
        return (
          <li key={label} className={`step-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="step-dot">{state === 'done' ? <Check size={16} aria-hidden="true" /> : i + 1}</span>
            {label}
          </li>
        );
      })}
    </ol>
  );
}

function OptionGroup({ legend, name, value, options, onChange }) {
  return (
    <fieldset className="option-group">
      <legend>{legend}</legend>
      <div className="options" style={{ '--cols': options.length }}>
        {options.map((o) => (
          <label key={o.value} className={`option ${value === o.value ? 'is-on' : ''}`}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.Icon && <o.Icon size={22} aria-hidden="true" />}
            <span className="option-label">{o.label}</span>
            {o.hint && <span className="option-hint">{o.hint}</span>}
            <span className="option-check" aria-hidden="true"><Check size={14} /></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Print() {
  const navigate = useNavigate();
  const toast = useToast();
  const [pricing, setPricing] = useState(null);
  const [order, setOrder] = useState(null); // { orderId, filename, pageCount, expiresAt }
  const [restoring, setRestoring] = useState(true);
  const [upload, setUpload] = useState({ busy: false, progress: 0, error: '' });
  const [drag, setDrag] = useState(false);
  const [settings, setSettings] = useState(DEFAULTS);
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [pay, setPay] = useState({ busy: false, sandbox: null });
  const inputRef = useRef(null);
  const countdown = useCountdown(order?.expiresAt);

  useEffect(() => {
    api.get('/pricing').then((r) => setPricing(r.data)).catch(() => {});
  }, []);

  // Refreshing must not lose the order: restore the unpaid one from this browser.
  useEffect(() => {
    const id = studentOrders.current();
    if (!id || !studentOrders.token(id)) { setRestoring(false); return; }
    api.get(`/orders/${id}`, { headers: studentOrders.headers(id) })
      .then(({ data }) => {
        if (data.status === 'AWAITING_PAYMENT' && data.filename) {
          setOrder({ orderId: id, filename: data.filename, pageCount: data.pageCount, expiresAt: data.expiresAt });
          if (data.settings) { setSettings(data.settings); setQuote(data.quote); }
        } else if (data.paidAt) {
          navigate(`/track/${id}`, { replace: true });
        } else {
          studentOrders.clearCurrent();
        }
      })
      .catch(() => studentOrders.clearCurrent())
      .finally(() => setRestoring(false));
  }, [navigate]);

  // Every settings change is priced by the server.
  useEffect(() => {
    if (!order) return undefined;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post('/orders/calculate-price', { orderId: order.orderId, ...settings }, { headers: studentOrders.headers(order.orderId) });
        setQuote(data.quote);
        setQuoteError('');
        setOrder((o) => ({ ...o, expiresAt: data.expiresAt }));
      } catch (e) {
        setQuoteError(errorText(e));
      } finally {
        setQuoting(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [order?.orderId, settings]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendFile = useCallback(async (file) => {
    if (!file) return;
    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setUpload({ busy: false, progress: 0, error: 'That is not a PDF. Save or export your file as PDF and try again.' });
      return;
    }
    if (file.size > MAX) {
      setUpload({ busy: false, progress: 0, error: 'That file is larger than 25 MB. Try compressing it first.' });
      return;
    }
    setUpload({ busy: true, progress: 0, error: '' });
    const form = new FormData();
    form.append('file', file);
    try {
      const { data } = await api.post('/upload', form, {
        onUploadProgress: (e) => setUpload((u) => ({ ...u, progress: e.total ? Math.round((e.loaded / e.total) * 100) : u.progress })),
      });
      studentOrders.save(data.orderId, data.trackingToken);
      setSettings(DEFAULTS);
      setQuote(null);
      setOrder({ orderId: data.orderId, filename: data.filename, pageCount: data.pageCount, expiresAt: data.expiresAt });
      setUpload({ busy: false, progress: 100, error: '' });
      toast(`${data.filename} uploaded and encrypted.`, 'success');
    } catch (e) {
      setUpload({ busy: false, progress: 0, error: errorText(e) });
    }
  }, [toast]);

  const startOver = () => {
    studentOrders.clearCurrent();
    setOrder(null);
    setQuote(null);
    setUpload({ busy: false, progress: 0, error: '' });
  };

  const verify = async (body) => {
    const { data } = await api.post('/payments/verify', { orderId: order.orderId, ...body }, { headers: studentOrders.headers(order.orderId) });
    if (data.refundNeeded) toast('Your payment arrived after the file expired. Ask the shop for a refund at the counter.', 'error');
    else toast('Payment verified. You are in the queue.', 'success');
    navigate(`/track/${order.orderId}`);
  };

  const startPayment = async () => {
    setPay({ busy: true, sandbox: null });
    try {
      const { data } = await api.post('/payments/create', { orderId: order.orderId }, { headers: studentOrders.headers(order.orderId) });
      setQuote(data.quote);
      if (data.sandbox) { setPay({ busy: false, sandbox: data }); return; }
      await loadRazorpay();
      const rz = new window.Razorpay({
        key: data.keyId, order_id: data.razorpayOrderId, amount: data.amountPaise, currency: 'INR',
        name: 'JustInk', description: `${order.filename} · ${order.orderId}`,
        theme: { color: '#5B3FE0' },
        handler: (resp) => verify(resp).catch((e) => toast(errorText(e), 'error')),
        modal: { ondismiss: () => setPay({ busy: false, sandbox: null }) },
      });
      rz.open();
    } catch (e) {
      toast(errorText(e), 'error');
      setPay({ busy: false, sandbox: null });
    }
  };

  const approveSandbox = async () => {
    setPay((p) => ({ ...p, busy: true }));
    try {
      await verify({ razorpay_order_id: pay.sandbox.razorpayOrderId });
    } catch (e) {
      toast(errorText(e), 'error');
      setPay({ busy: false, sandbox: null });
    }
  };

  const set = (k) => (v) => setSettings((s) => ({ ...s, [k]: v }));
  const copies = (n) => set('copies')(Math.min(500, Math.max(1, Number.isFinite(n) ? Math.round(n) : 1)));
  const rate = (k) => (pricing ? `${rupees(pricing.rates[k])} / side` : '');
  const step = !order ? 0 : quote ? 2 : 1;
  const expired = countdown && countdown.left <= 0;

  return (
    <div className="flow">
      <div className="wrap">
        <header className="flow-head">
          <p className="eyebrow">Print a document</p>
          <h1 className="flow-title">Upload, choose, pay. <span className="muted">That’s it.</span></h1>
          <Steps step={step} />
        </header>

        {restoring ? (
          <div className="flow-grid"><div className="skeleton" style={{ height: 320 }} /><div className="skeleton" style={{ height: 320 }} /></div>
        ) : (
          <div className="flow-grid">
            <div className="flow-main">
              <section className="panel" aria-labelledby="s-upload">
                <div className="panel-head">
                  <h2 id="s-upload"><span className="panel-num">1</span>Upload your PDF</h2>
                  {order && <button type="button" className="btn btn-ghost btn-sm" onClick={startOver}><RotateCcw size={16} aria-hidden="true" />Different file</button>}
                </div>

                {order ? (
                  <div className="file-card">
                    <span className="file-icon"><FileText size={26} aria-hidden="true" /></span>
                    <div className="file-meta">
                      <strong>{order.filename}</strong>
                      <span>{order.pageCount} {order.pageCount === 1 ? 'page' : 'pages'} · <Lock size={13} aria-hidden="true" /> Encrypted</span>
                    </div>
                    <CheckCircle2 size={24} className="file-ok" aria-label="Uploaded" />
                  </div>
                ) : (
                  <label
                    className={`dropzone ${drag ? 'is-drag' : ''} ${upload.busy ? 'is-busy' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                    onDragLeave={() => setDrag(false)}
                    onDrop={(e) => { e.preventDefault(); setDrag(false); sendFile(e.dataTransfer.files?.[0]); }}
                  >
                    <input
                      ref={inputRef} type="file" accept="application/pdf,.pdf" className="sr-only" disabled={upload.busy}
                      aria-describedby="drop-hint" onChange={(e) => { sendFile(e.target.files?.[0]); e.target.value = ''; }}
                    />
                    {upload.busy ? (
                      <>
                        <span className="drop-icon"><Spinner label="Uploading" /></span>
                        <strong>Uploading and encrypting… {upload.progress}%</strong>
                        <span className="progress" role="progressbar" aria-valuenow={upload.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                          <span style={{ transform: `scaleX(${upload.progress / 100})` }} />
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="drop-icon"><UploadCloud size={30} aria-hidden="true" /></span>
                        <strong>Drop your PDF here</strong>
                        <span id="drop-hint" className="muted">or <u>choose a file</u> · PDF only, up to 25 MB</span>
                      </>
                    )}
                  </label>
                )}
                {upload.error && <div style={{ marginTop: 14 }}><Notice tone="danger">{upload.error}</Notice></div>}
              </section>

              <section className={`panel ${order ? '' : 'is-locked'}`} aria-labelledby="s-settings" aria-disabled={!order}>
                <div className="panel-head"><h2 id="s-settings"><span className="panel-num">2</span>Choose settings</h2></div>
                <fieldset disabled={!order || pay.busy} className="settings">
                  <OptionGroup legend="Colour" name="colorMode" value={settings.colorMode} onChange={set('colorMode')} options={[
                    { value: 'BW', label: 'Black & white', hint: rate(`BW_${settings.sides}`) },
                    { value: 'COLOR', label: 'Colour', hint: rate(`COLOR_${settings.sides}`) },
                  ]} />
                  <OptionGroup legend="Sides" name="sides" value={settings.sides} onChange={set('sides')} options={[
                    { value: 'SINGLE', label: 'Single-sided', hint: 'One page per sheet' },
                    { value: 'DOUBLE', label: 'Double-sided', hint: 'Fewer sheets' },
                  ]} />
                  <OptionGroup legend="Paper size" name="paperSize" value={settings.paperSize} onChange={set('paperSize')}
                    options={(pricing?.paperSizes || ['A4', 'A3', 'Letter']).map((p) => ({ value: p, label: p }))} />
                  <div className="option-group">
                    <label htmlFor="copies" className="legend">Copies</label>
                    <div className="stepper">
                      <button type="button" className="icon-btn" onClick={() => copies(settings.copies - 1)} disabled={settings.copies <= 1} aria-label="One fewer copy"><Minus size={20} /></button>
                      <input id="copies" className="input mono" inputMode="numeric" value={settings.copies}
                        onChange={(e) => copies(parseInt(e.target.value.replace(/\D/g, ''), 10))} aria-describedby="copies-hint" />
                      <button type="button" className="icon-btn" onClick={() => copies(settings.copies + 1)} disabled={settings.copies >= 500} aria-label="One more copy"><Plus size={20} /></button>
                      <span id="copies-hint" className="muted">1 to 500</span>
                    </div>
                  </div>
                </fieldset>
              </section>
            </div>

            <aside className="summary" aria-labelledby="s-pay">
              <h2 id="s-pay"><span className="panel-num">3</span>Pay</h2>
              <dl className="summary-list">
                <div><dt>Pages</dt><dd>{order ? order.pageCount : '–'}</dd></div>
                <div><dt>Print</dt><dd>{LABELS.colorMode[settings.colorMode]}, {LABELS.sides[settings.sides].toLowerCase()}</dd></div>
                <div><dt>Paper</dt><dd>{settings.paperSize} × {settings.copies} {settings.copies === 1 ? 'copy' : 'copies'}</dd></div>
                <div><dt>Printed sides</dt><dd className="mono">{quote ? quote.sidesPrinted : '–'}</dd></div>
                <div><dt>Sheets</dt><dd className="mono">{quote ? quote.sheets : '–'}</dd></div>
              </dl>
              <div className="summary-total" aria-live="polite">
                <span>Total</span>
                <strong className="mono">{quote ? rupees(quote.amount) : '–'}</strong>
                {quoting && order && <span className="summary-updating"><Spinner label="Updating price" />Updating</span>}
              </div>
              {quoteError && <Notice tone="danger">{quoteError}</Notice>}
              {order && countdown && (
                <p className={`summary-timer ${countdown.left < 5 * 60_000 ? 'is-low' : ''}`}>
                  <Clock size={16} aria-hidden="true" />
                  {expired ? 'This upload has expired. Upload it again.' : <>Unpaid file is deleted in <strong className="mono">{countdown.text}</strong></>}
                </p>
              )}
              <button type="button" className="btn btn-lg btn-violet summary-pay" disabled={!order || !quote || quoting || pay.busy || expired || !!quoteError} onClick={startPayment}>
                {pay.busy ? <Spinner label="Starting payment" /> : <Lock size={18} aria-hidden="true" />}
                {quote ? `Pay ${rupees(quote.amount)}` : 'Pay'}
              </button>
              <p className="summary-note"><ShieldCheck size={16} aria-hidden="true" />The price comes from the shop’s server. Your file is burned after it prints.</p>
            </aside>
          </div>
        )}
        <p className="flow-foot muted">Already paid? <Link to="/track" className="link-arrow" style={{ display: 'inline-flex' }}>Track an order <ArrowRight size={16} aria-hidden="true" /></Link></p>
      </div>

      <Dialog open={!!pay.sandbox} onClose={() => !pay.busy && setPay({ busy: false, sandbox: null })} labelledBy="sandbox-title" className="sandbox-dialog">
        <span className="sandbox-tag">Test mode</span>
        <h2 id="sandbox-title">Test payment, no money is charged</h2>
        <p className="muted">This shop is running JustInk in sandbox mode. Approving marks the order as paid so you can try the full flow.</p>
        <div className="sandbox-amount">
          <span>{order?.filename}</span>
          <strong className="mono">{pay.sandbox && rupees(pay.sandbox.amount)}</strong>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setPay({ busy: false, sandbox: null })} disabled={pay.busy}>Cancel</button>
          <button type="button" className="btn btn-violet" onClick={approveSandbox} disabled={pay.busy} autoFocus>
            {pay.busy && <Spinner label="Approving" />}Approve test payment
          </button>
        </div>
      </Dialog>
    </div>
  );
}
