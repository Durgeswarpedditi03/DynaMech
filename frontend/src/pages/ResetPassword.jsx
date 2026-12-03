import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../services/api';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const token = params.get('token') || '';
  const email = params.get('email') || '';
  const role = params.get('role') || '';

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setIsSubmitting(true);
    try {
      const result = await api.resetPassword({ token, email, role, password });
      setMessage(result.message);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="auth-shell section-shell">
      <div className="auth-card">
        <div className="eyebrow">Account recovery</div>
        <h2>Choose a new password</h2>
        {!token || !email || !role ? <p className="form-error">This reset link is incomplete.</p> : (
          <form className="auth-form" onSubmit={submit}>
            <label><span>New password</span><input type="password" minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            {message && <p className="form-success" role="status">{message}</p>}
            <button className="btn btn-primary" disabled={isSubmitting}>{isSubmitting ? 'Saving...' : 'Update password'}</button>
          </form>
        )}
        <p className="auth-footer"><Link to="/login">Return to login</Link></p>
      </div>
    </section>
  );
}
