import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, BellRing, CheckCircle2, Flame, FolderOpen, KeyRound, ListOrdered, Megaphone, MessageCircle, MonitorSmartphone,
  Printer, ScanLine, ShieldCheck, Upload, Users, Wallet, Wifi, Usb, SlidersHorizontal, HelpCircle,
} from 'lucide-react';
import { Reveal } from '../components/ui';
import '../styles/landing.css';

function Hero() {
  return (
    <section className="hero">
      <div className="wrap hero-grid">
        <Reveal as="h1" className="hero-title">
          Skip the print queue. Your file burns after <em className="ink-text">it prints.</em>
        </Reveal>
        <Reveal className="hero-side" delay={0.15}>
          <p className="eyebrow"><span className="dot" aria-hidden="true" />For college print shops</p>
          <p className="hero-copy">Upload a PDF, pick your settings and pay from your phone. Collect it when it is ready, and we delete it for you.</p>
          <div className="hero-actions">
            <Link to="/print" className="btn btn-lg">Print a document <ArrowRight size={20} className="arrow" aria-hidden="true" /></Link>
            <Link to="/track" className="link-arrow">Track an order <ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const PREVIEW_ROWS = [
  { id: 'JIK-4F9A…C21', meta: '12 pages · 2 copies · B&W · Double · A4', status: 'Printing', tone: 'violet', action: 'Confirm & burn' },
  { id: 'JIK-B07E…9D4', meta: '3 pages · 1 copy · Colour · Single · A4', status: 'In queue', tone: 'info', action: 'Print' },
  { id: 'JIK-21CD…E8F', meta: '40 pages · 1 copy · B&W · Double · A4', status: 'In queue', tone: 'info', action: 'Print' },
  { id: 'JIK-9E55…07B', meta: '6 pages · 5 copies · B&W · Single · A3', status: 'Burned', tone: 'success', action: 'Done' },
];

function ProductBand() {
  return (
    <section className="dark section product">
      <div className="wrap">
        <Reveal as="h2" className="product-title">
          One calm queue for the whole shop. <span>Only paid orders</span> show up, and each goes to the printer in <span>one tap</span>.
        </Reveal>
        <Reveal className="preview-shell" delay={0.1}>
          <div className="preview-glow" aria-hidden="true" />
          <figure className="preview" aria-label="Preview of the shop owner dashboard with sample orders">
            <div className="preview-bar" aria-hidden="true"><i /><i /><i /><span>Owner dashboard</span></div>
            <div className="preview-body" aria-hidden="true">
              <div className="preview-stats">
                {[['Paid', '14'], ['Waiting', '2'], ['Printing', '1'], ['Burned', '11']].map(([k, v]) => (
                  <div key={k} className="preview-stat"><span>{k}</span><strong>{v}</strong></div>
                ))}
              </div>
              <div className="preview-rows">
                {PREVIEW_ROWS.map((r) => (
                  <div key={r.id} className="preview-row">
                    <div><strong className="mono">{r.id}</strong><span>{r.meta}</span></div>
                    <span className={`badge badge-${r.tone}`}>{r.status}</span>
                    <span className={`preview-btn ${r.action === 'Done' ? 'is-done' : ''}`}>{r.action}</span>
                  </div>
                ))}
              </div>
            </div>
            <figcaption className="sr-only">Sample orders, not real customers.</figcaption>
          </figure>
        </Reveal>
      </div>
    </section>
  );
}

const PILLS = ['A4', 'A3', 'Letter', 'B&W', 'Colour', 'Single-sided', 'Double-sided', 'Up to 500 copies', 'Up to 25 MB'];

function GradientBand() {
  const row = (items, reverse) => (
    <div className={`marquee ${reverse ? 'reverse' : ''}`} aria-hidden="true">
      <div className="marquee-track">
        {[...items, ...items].map((p, i) => <span key={i} className="pill">{p}</span>)}
      </div>
    </div>
  );
  return (
    <section className="ink-band" aria-labelledby="any-pdf">
      <div className="wrap">
        <Reveal as="h2" id="any-pdf" className="ink-title">Any PDF. Any phone. No driver.</Reveal>
        <p className="sr-only">Options: {PILLS.join(', ')}.</p>
      </div>
      {row(PILLS)}
      {row([...PILLS].reverse(), true)}
    </section>
  );
}

const PROBLEMS = [
  { Icon: Users, title: 'A crowded counter', text: 'At peak hours everyone queues to say the same few things to one person.' },
  { Icon: MessageCircle, title: 'Files over WhatsApp', text: 'Students send PDFs to the shop’s personal number or hand over a USB stick.' },
  { Icon: Megaphone, title: 'Settings said out loud', text: '“Double-sided, two copies, only pages 3 to 9.” Shouted across the counter.' },
  { Icon: MonitorSmartphone, title: 'PDFs left behind', text: 'Mark sheets, ID cards and assignments pile up on the shop computer for months.' },
  { Icon: HelpCircle, title: 'No idea when it’s ready', text: 'So people wait at the counter, or come back too early and wait again.' },
];

function Problems() {
  return (
    <section className="section">
      <div className="wrap">
        <Reveal className="section-head">
          <p className="eyebrow">The problem</p>
          <h2 className="title">Printing at college is stuck in the queue.</h2>
        </Reveal>
        <div className="problem-grid">
          {PROBLEMS.map((p, i) => (
            <Reveal key={p.title} className="problem-card" delay={i * 0.06}>
              <div className="problem-top"><span className="problem-num mono">0{i + 1}</span><p.Icon size={28} strokeWidth={1.5} aria-hidden="true" /></div>
              <h3>{p.title}</h3>
              <p>{p.text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function PrinterArt() {
  // Original top-down printer: body, output tray, a fresh sheet with an ink mark.
  return (
    <svg className="printer-art" viewBox="0 0 240 240" aria-hidden="true">
      <defs>
        <linearGradient id="pa-ink" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#4C9BE8" /><stop offset=".5" stopColor="#7B61FF" /><stop offset="1" stopColor="#FF3D9A" /></linearGradient>
      </defs>
      <rect x="34" y="52" width="172" height="136" rx="28" fill="#17122A" />
      <rect x="48" y="64" width="144" height="40" rx="14" fill="#241d3d" />
      <rect x="62" y="80" width="116" height="8" rx="4" fill="#090612" />
      <circle cx="176" cy="160" r="7" fill="#5ee0a0" />
      <rect x="132" y="156" width="30" height="8" rx="4" fill="#2b2545" />
      <g className="printer-sheet">
        <rect x="76" y="118" width="88" height="96" rx="8" fill="#fff" />
        <rect x="88" y="132" width="52" height="6" rx="3" fill="#e2e0e8" />
        <rect x="88" y="144" width="64" height="6" rx="3" fill="#e2e0e8" />
        <rect x="88" y="156" width="40" height="6" rx="3" fill="#e2e0e8" />
        <path d="M120 170c6 7.4 9 12.6 9 17a9 9 0 0 1-18 0c0-4.4 3-9.6 9-17z" fill="url(#pa-ink)" />
      </g>
    </svg>
  );
}

const STEPS = [
  { Icon: Upload, title: 'Upload', text: 'Drop in any PDF up to 25 MB. We count the pages for you.' },
  { Icon: SlidersHorizontal, title: 'Choose', text: 'Colour or B&W, single or double, paper size and copies.' },
  { Icon: Wallet, title: 'Pay', text: 'Pay online. The price comes from the shop, not a guess.' },
  { Icon: Printer, title: 'Collect', text: 'Watch your place in line and walk in when it’s printed.' },
];

function HowItWorks() {
  return (
    <section className="section how" id="how">
      <div className="wrap">
        <Reveal className="section-head center">
          <p className="eyebrow">How it works</p>
          <h2 className="title">Four steps. No login, no app.</h2>
        </Reveal>
        <div className="how-stage">
          <div className="how-center" aria-hidden="true">
            <span className="ring r1" /><span className="ring r2" /><span className="ring r3" />
            <PrinterArt />
          </div>
          <ol className="how-steps">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.title} className={`how-step s${i + 1}`} delay={i * 0.08}>
                <span className="how-icon"><s.Icon size={22} aria-hidden="true" /></span>
                <div><h3><span className="mono muted">{i + 1}.</span> {s.title}</h3><p>{s.text}</p></div>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

const LIVE = [
  { Icon: CheckCircle2, tone: 'success', title: 'Payment verified', sub: '₹24 · B&W · 2 copies', cls: 'c1' },
  { Icon: ListOrdered, tone: 'info', title: '3 orders ahead', sub: 'About 8 minutes', cls: 'c2' },
  { Icon: Printer, tone: 'violet', title: 'Printing now', sub: 'Head to the counter', cls: 'c3' },
  { Icon: Flame, tone: 'warning', title: 'Document burned', sub: 'Key destroyed, file deleted', cls: 'c4' },
];

function LiveUpdates() {
  return (
    <section className="section live">
      <div className="wrap live-grid">
        <Reveal>
          <p className="eyebrow"><BellRing size={16} aria-hidden="true" />Live tracking</p>
          <h2 className="title" style={{ marginTop: 12 }}>Know the moment it’s ready.</h2>
          <p className="lead" style={{ marginTop: 20 }}>
            Your tracker updates every few seconds: payment, your place in line, printing, and the moment your file is gone.
            No refreshing, no asking at the counter.
          </p>
          <Link to="/track" className="btn btn-ghost btn-lg" style={{ marginTop: 32 }}>Track an order <ArrowRight size={18} className="arrow" aria-hidden="true" /></Link>
        </Reveal>
        <div className="live-stage" aria-label="Example status updates" role="img">
          {LIVE.map((c, i) => (
            <Reveal key={c.title} className={`live-card ${c.cls}`} delay={0.15 + i * 0.18} y={40}>
              <div className="live-float">
                <span className={`live-icon tone-${c.tone}`}><c.Icon size={20} aria-hidden="true" /></span>
                <div><strong>{c.title}</strong><span>{c.sub}</span></div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const STAGES = [
  {
    key: 'encrypt', label: 'Encrypt', Icon: KeyRound,
    title: 'Locked the second it lands.',
    text: 'Your PDF is encrypted with AES-256 using a key made only for that file. On disk it is unreadable noise. Nobody browses a folder of student files.',
    points: ['One key per document', 'Unpaid files expire in 30 minutes', 'Tracking details stay in your browser'],
  },
  {
    key: 'print', label: 'Print', Icon: Printer,
    title: 'Unlocked only to print.',
    text: 'The shop sees paid orders as a list of settings, not a folder of files. The PDF is decrypted only on its way to the printer.',
    points: ['Settings travel with the file', 'A failed print never deletes it', 'Retry without uploading again'],
  },
  {
    key: 'burn', label: 'Burn', Icon: Flame,
    title: 'Burned after it prints.',
    text: 'When the shop confirms the paper came out, the key is destroyed and the file is deleted. Your tracker shows the time it happened.',
    points: ['Key destroyed first', 'File overwritten, then deleted', 'Filename removed from records'],
  },
];

function Privacy() {
  const [active, setActive] = useState(0);
  const tabs = useRef([]);
  const onKey = (e) => {
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    const next = (active + dir + STAGES.length) % STAGES.length;
    setActive(next);
    tabs.current[next]?.focus();
  };
  const s = STAGES[active];
  return (
    <section className="dark section privacy" id="privacy">
      <div className="wrap">
        <Reveal className="section-head">
          <p className="eyebrow"><ShieldCheck size={16} aria-hidden="true" />Burn After Print</p>
          <h2 className="title">Your file has a short, private life.</h2>
        </Reveal>
        <Reveal className="folder" delay={0.1}>
          <div className="folder-tabs" role="tablist" aria-label="Privacy stages" onKeyDown={onKey}>
            {STAGES.map((st, i) => (
              <button
                key={st.key} ref={(el) => (tabs.current[i] = el)} type="button" role="tab" id={`tab-${st.key}`}
                aria-selected={i === active} aria-controls={`panel-${st.key}`} tabIndex={i === active ? 0 : -1}
                className={`folder-tab tab-${st.key}`} onClick={() => setActive(i)}
              >
                <st.Icon size={18} aria-hidden="true" />{st.label}
              </button>
            ))}
          </div>
          <div className={`folder-panel panel-${s.key}`} role="tabpanel" id={`panel-${s.key}`} aria-labelledby={`tab-${s.key}`} key={s.key}>
            <div>
              <span className="folder-step mono">0{active + 1} / 03</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
            <ul>{s.points.map((p) => <li key={p}><CheckCircle2 size={20} aria-hidden="true" />{p}</li>)}</ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const FACTS = [
  ['25 MB', 'maximum upload'],
  ['AES-256', 'encryption, one key per file'],
  ['30 min', 'until an unpaid file is deleted'],
  ['0', 'drivers to install'],
];

function Facts() {
  return (
    <section className="section facts" id="facts">
      <div className="wrap facts-grid">
        {FACTS.map(([big, small], i) => (
          <Reveal key={big} className="fact" delay={i * 0.06}>
            <strong>{big}</strong><span>{small}</span>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

function Owners() {
  const items = [
    { Icon: ListOrdered, text: 'Only paid orders, oldest first' },
    { Icon: Wifi, text: 'Print over Wi-Fi to PDF-ready printers' },
    { Icon: Usb, text: 'Or over USB through a small Windows agent' },
    { Icon: ScanLine, text: 'Settings come with every job, nothing to retype' },
    { Icon: FolderOpen, text: 'No student files pile up on your PC' },
    { Icon: BellRing, text: 'A ping when a new paid order arrives' },
  ];
  return (
    <section className="section owners" id="owners">
      <div className="wrap owners-panel">
        <Reveal>
          <p className="eyebrow">For shop owners</p>
          <h2 className="title" style={{ marginTop: 12 }}>Run the counter from one screen.</h2>
          <p className="lead" style={{ marginTop: 20 }}>
            One button per job. Print, confirm, done. Students stop crowding the counter because they can see exactly where they are.
          </p>
          <Link to="/owner/login" className="btn btn-lg" style={{ marginTop: 32 }}>Owner login <ArrowRight size={18} className="arrow" aria-hidden="true" /></Link>
        </Reveal>
        <ul className="owners-list">
          {items.map((it, i) => (
            <Reveal as="li" key={it.text} delay={i * 0.05}><it.Icon size={22} aria-hidden="true" />{it.text}</Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <>
      <Hero />
      <ProductBand />
      <GradientBand />
      <Problems />
      <HowItWorks />
      <LiveUpdates />
      <Privacy />
      <Facts />
      <Owners />
    </>
  );
}
