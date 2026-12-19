import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Menu, X } from 'lucide-react';
import { LogoMark, OfflineBar, RollLabel } from './ui';

const LINKS = [
  { to: '/#how', label: 'How it works' },
  { to: '/#privacy', label: 'Privacy' },
  { to: '/track', label: 'Track order' },
  { to: '/#owners', label: 'For shops' },
];

function NavLinks({ onNavigate }) {
  return (
    <ul className="nav-links">
      {LINKS.map((l) => (
        <li key={l.to}>
          {l.to.includes('#')
            ? <Link to={l.to} onClick={onNavigate}><RollLabel>{l.label}</RollLabel></Link>
            : <NavLink to={l.to} onClick={onNavigate}><RollLabel>{l.label}</RollLabel></NavLink>}
        </li>
      ))}
    </ul>
  );
}

export function Logo() {
  return <Link to="/" className="logo" aria-label="JustInk home"><LogoMark />JustInk</Link>;
}

function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  const reduce = useReducedMotion();
  const { pathname } = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 140);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => setMenu(false), [pathname]);
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : '';
    const onKey = (e) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  const menuBtn = (
    <button type="button" className="icon-btn nav-menu-btn" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)}>
      <Menu size={22} />
    </button>
  );

  return (
    <>
      <header className="nav-top">
        <div className="wrap">
          <Logo />
          <nav aria-label="Main"><NavLinks /></nav>
          <div className="nav-end">
            <Link to="/print" className="btn">Print a document <ArrowRight size={18} className="arrow" aria-hidden="true" /></Link>
            {menuBtn}
          </div>
        </div>
      </header>

      <AnimatePresence>
        {scrolled && !menu && (
          <motion.div
            className="nav-float"
            initial={reduce ? false : { opacity: 0, y: -24, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -24, scale: 0.92 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <Logo />
            <nav aria-label="Main (compact)"><NavLinks /></nav>
            <Link to="/print" className="btn btn-light btn-sm">Print</Link>
            {menuBtn}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {menu && (
          <motion.div
            className="menu-sheet" role="dialog" aria-modal="true" aria-label="Menu"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
          >
            <div className="menu-sheet-head">
              <Logo />
              <button type="button" className="icon-btn" aria-label="Close menu" onClick={() => setMenu(false)} autoFocus><X size={22} /></button>
            </div>
            <nav aria-label="Mobile">
              {LINKS.map((l) => (l.to.includes('#')
                ? <Link key={l.to} to={l.to} onClick={() => setMenu(false)}>{l.label}</Link>
                : <Link key={l.to} to={l.to}>{l.label}</Link>))}
            </nav>
            <div className="menu-sheet-foot">
              <Link to="/print" className="btn btn-light btn-lg">Print a document <ArrowRight size={18} aria-hidden="true" /></Link>
              <Link to="/owner/login" className="btn btn-ghost btn-lg">Shop owner login</Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Footer() {
  return (
    <div className="footer-shell">
      <footer className="footer">
        <p className="footer-close">Print it. Pick it up. <span className="ink-text">Forget it.</span></p>
        <div className="footer-grid">
          <div>
            <Logo />
            <p style={{ color: 'var(--dark-muted)', marginTop: 12, maxWidth: '34ch' }}>
              A print queue for college shops. Your PDF is encrypted with its own key and burned once it prints.
            </p>
          </div>
          <div>
            <h3>Students</h3>
            <ul><li><Link to="/print">Print a document</Link></li><li><Link to="/track">Track an order</Link></li><li><Link to="/#how">How it works</Link></li></ul>
          </div>
          <div>
            <h3>Privacy</h3>
            <ul><li><Link to="/#privacy">Burn after print</Link></li><li><Link to="/#facts">The facts</Link></li></ul>
          </div>
          <div>
            <h3>Shops</h3>
            <ul><li><Link to="/#owners">For shop owners</Link></li><li><Link to="/owner/login">Owner login</Link></li></ul>
          </div>
        </div>
        <div className="footer-base">
          <span>© {new Date().getFullYear()} JustInk</span>
          <span>Prices in ₹ · Payments by Razorpay</span>
        </div>
      </footer>
    </div>
  );
}

// Scroll to #hash after navigation, or to the top on a new page.
function ScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView(), 50);
      return () => clearTimeout(t);
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export default function Layout() {
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <ScrollManager />
      <Nav />
      <main id="main"><Outlet /></main>
      <Footer />
      <OfflineBar />
    </>
  );
}
