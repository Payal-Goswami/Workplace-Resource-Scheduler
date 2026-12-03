import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth/AuthProvider';

export default function Login() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { session } = useAuth();

  useEffect(() => {
    if (session) navigate('/dashboard', { replace: true });
  }, [session, navigate]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');

    try {
      if (mode === 'signup') {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { name } },
        });
        if (error) throw error;
        setMessage('Check your email to confirm your account.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card">
        <div className="login-panel">
          <div className="brand login-brand">
            <span className="brand-mark">R</span>
            <span>Workplace Room Booking System</span>
          </div>
          <div className="login-copy">
            <p className="eyebrow">Workspace access</p>
            <h1>{mode === 'login' ? 'Welcome back' : 'Create an account'}</h1>
            <p>{mode === 'login' ? 'Sign in to reserve a room for your next meeting.' : 'Set up access for your workplace.'}</p>
          </div>
          <form className="login-form" onSubmit={submit}>
            {mode === 'signup' && (
              <label>
                Full name
                <input value={name} onChange={(event) => setName(event.target.value)} required />
              </label>
            )}
            <label>
              Email address
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </label>
            <label>
              Password
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            </label>
            {message && <div className="form-message">{message}</div>}
            <button className="primary-button full" type="submit" disabled={busy}>
              {busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
          <button className="switch-auth" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
            {mode === 'login' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
        </div>
        <div className="login-photo" aria-hidden="true">
          <div className="login-photo-overlay">
            <span>Room availability</span>
            <strong>Find the right space, right on time.</strong>
          </div>
        </div>
      </section>
    </main>
  );
}
