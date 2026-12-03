import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { api } from '../services/api';

export default function AdminLogin({ onLogin }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const result = await api.loginAdmin(form);
      onLogin(result.user, result.token);
      navigate('/admin/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="auth-shell section-shell admin-login-shell">
      <div className="auth-card">
        <div className="admin-login-icon"><ShieldCheck size={23} /></div>
        <div className="eyebrow">Admin access</div>
        <h2>Sign in to DynaMech</h2>
        <p className="muted-copy">Manage platform activity from your admin dashboard.</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="username"
              value={form.email}
              onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
              required
            />
          </label>
          <label>
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              value={form.password}
              onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
              required
            />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in...' : 'Admin sign in'}
          </button>
        </form>
        <p className="auth-footer">Forgot your password? Contact your platform administrator to reset it.</p>
        <p className="auth-footer"><Link to="/">Return to DynaMech</Link></p>
      </div>
    </section>
  );
}
