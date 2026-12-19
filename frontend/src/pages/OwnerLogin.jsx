import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Lock } from 'lucide-react';
import { api, errorText, owner } from '../api';
import { Logo } from '../components/Layout';
import { Notice, Spinner } from '../components/ui';
import '../styles/owner.css';

export default function OwnerLogin() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (owner.get()) return <Navigate to="/owner/dashboard" replace />;

  const submit = async (e) => {
    e.preventDefault();
    if (!email || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/employee/login', { email, password });
      owner.save(data.token, data.user);
      navigate('/owner/dashboard', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <section className="login-art dark" aria-hidden="true">
        <Logo />
        <p className="login-statement">The queue runs itself. <span>You just press print.</span></p>
        <div className="login-cards">
          <span className="badge badge-success">Payment verified</span>
          <span className="badge badge-violet">Printing now</span>
          <span className="badge badge-warning">Document burned</span>
        </div>
      </section>
      <section className="login-form-wrap">
        <form className="login-form" onSubmit={submit} noValidate>
          <div className="login-mobile-logo"><Logo /></div>
          <p className="eyebrow"><Lock size={15} aria-hidden="true" />Shop owners</p>
          <h1>Log in to your counter</h1>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error} required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="password-row">
              <input id="password" className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} required />
              <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                {show ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          <button className="btn btn-lg" type="submit" disabled={busy}>
            {busy ? <Spinner label="Logging in" /> : null}Log in <ArrowRight size={18} className="arrow" aria-hidden="true" />
          </button>
          <p className="muted login-help">Forgot it? The owner account is set up on the server. Ask whoever installed JustInk.</p>
        </form>
      </section>
    </main>
  );
}
