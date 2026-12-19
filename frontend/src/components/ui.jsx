import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle, CheckCircle2, Clock, Flame, Hourglass, Info, ListOrdered, Lock, Printer, Send, WifiOff, X, XCircle,
} from 'lucide-react';

export function LogoMark(props) {
  // An ink drop falling onto a folded sheet of paper.
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" {...props}>
      <rect width="40" height="40" rx="12" fill="#090612" />
      <path d="M11 9.5h12.5l6 6V31a1.5 1.5 0 0 1-1.5 1.5H11A1.5 1.5 0 0 1 9.5 31V11A1.5 1.5 0 0 1 11 9.5z" fill="#fff" />
      <path d="M23.5 9.5v4.5a1.5 1.5 0 0 0 1.5 1.5h4.5" fill="#d9d4ff" />
      <path d="M19.5 13.5c3.4 4.2 5.2 7.2 5.2 9.7a5.2 5.2 0 0 1-10.4 0c0-2.5 1.8-5.5 5.2-9.7z" fill="url(#jk-ink)" />
      <defs>
        <linearGradient id="jk-ink" x1="14" y1="14" x2="25" y2="29" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4C9BE8" /><stop offset=".45" stopColor="#7B61FF" /><stop offset="1" stopColor="#FF3D9A" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function Roll({ children }) {
  const text = String(children);
  return (
    <span className="roll" aria-hidden="true">
      {[...text].map((ch, i) => <span key={i} style={{ '--i': i }}>{ch}</span>)}
    </span>
  );
}
export const RollLabel = ({ children }) => (<><Roll>{children}</Roll><span className="sr-only">{children}</span></>);

// Fade and rise into view. Content shows anyway if the observer never fires.
export function Reveal({ children, delay = 0, y = 28, as = 'div', className, ...rest }) {
  const reduce = useReducedMotion();
  const [forced, setForced] = useState(false);
  useEffect(() => { const t = setTimeout(() => setForced(true), 2500); return () => clearTimeout(t); }, []);
  const Tag = motion[as];
  if (reduce) return <Tag className={className} {...rest}>{children}</Tag>;
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      animate={forced ? { opacity: 1, y: 0 } : undefined}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export const STATUS = {
  AWAITING_PAYMENT: { label: 'Waiting for payment', tone: 'warning', Icon: Clock },
  WAITING_IN_QUEUE: { label: 'In queue', tone: 'info', Icon: ListOrdered },
  READY_TO_PRINT: { label: 'Sent to printer', tone: 'violet', Icon: Send },
  PRINTING: { label: 'Printing', tone: 'violet', Icon: Printer },
  PRINT_FAILED: { label: 'Print failed', tone: 'danger', Icon: XCircle },
  COMPLETED: { label: 'Printed', tone: 'success', Icon: CheckCircle2 },
  EXPIRED: { label: 'Expired', tone: 'neutral', Icon: Hourglass },
};

export function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, tone: 'neutral', Icon: Info };
  return <span className={`badge badge-${s.tone}`}><s.Icon aria-hidden="true" />{s.label}</span>;
}

export function BurnBadge({ documentStatus }) {
  if (documentStatus === 'BURN_AFTER_PRINT_COMPLETED') return <span className="badge badge-success"><Flame aria-hidden="true" />Burned</span>;
  if (documentStatus === 'EXPIRED') return <span className="badge"><Flame aria-hidden="true" />Burned (expired)</span>;
  if (documentStatus === 'DELETION_FAILED_RETRY_REQUIRED') return <span className="badge badge-danger"><AlertTriangle aria-hidden="true" />Burn retrying</span>;
  if (documentStatus === 'BURNING_DOCUMENT' || documentStatus === 'PRINT_COMPLETED') return <span className="badge badge-warning"><Flame aria-hidden="true" />Burning</span>;
  return <span className="badge badge-violet"><Lock aria-hidden="true" />Encrypted</span>;
}

export function Notice({ tone = 'info', children }) {
  const Icon = { danger: AlertTriangle, warning: AlertTriangle, success: CheckCircle2, info: Info }[tone];
  return <div className={`notice notice-${tone}`} role={tone === 'danger' ? 'alert' : 'status'}><Icon aria-hidden="true" /><div>{children}</div></div>;
}

// Native <dialog>: focus trap, Escape and backdrop come from the browser.
export function Dialog({ open, onClose, labelledBy, children, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-labelledby={labelledBy}
      onCancel={(e) => { e.preventDefault(); onClose?.(); }}
      onClick={(e) => { if (e.target === ref.current) onClose?.(); }}
    >
      {open && <div className="dialog-body">{children}</div>}
    </dialog>
  );
}

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback((message, type = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-3), { id, message, type }]);
    setTimeout(() => dismiss(id), type === 'error' ? 8000 : 5000);
  }, [dismiss]);
  const Icon = { success: CheckCircle2, error: AlertTriangle, info: Info };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => {
          const I = Icon[t.type];
          return (
            <div key={t.id} className={`toast toast-${t.type}`} role={t.type === 'error' ? 'alert' : 'status'}>
              <I size={20} aria-hidden="true" /><p>{t.message}</p>
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={16} /></button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function OfflineBar() {
  const online = useOnline();
  if (online) return null;
  return <div className="offline-bar" role="status"><WifiOff size={18} aria-hidden="true" />You are offline. We will catch up when you reconnect.</div>;
}

export function Spinner({ label = 'Loading' }) {
  return <span className="spinner" role="status" aria-label={label} />;
}
