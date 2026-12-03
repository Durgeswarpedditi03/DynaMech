import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../services/api';

const initialForm = {
  role: 'mechanic',
  name: '',
  email: '',
  password: '',
  phone: '',
  address: '',
  vehicleTypes: [],
  skills: '',
  experienceYears: '0',
  vehicleDetails: ''
};

function FileField({ label, name, required = false, multiple = false, accept = 'image/*,.pdf' }) {
  return (
    <label>
      <span>{label}{required ? ' *' : ' (optional)'}</span>
      <input type="file" name={name} accept={accept} required={required} multiple={multiple} />
      <small className="field-hint">JPG, PNG, WEBP or PDF; maximum 5 MB per file.</small>
    </label>
  );
}

export default function WorkerAuth({ mode = 'login', onLogin }) {
  const isRegister = mode === 'register';
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const navigate = useNavigate();

  const setField = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  };

  const toggleVehicleType = (type) => {
    setForm((current) => ({
      ...current,
      vehicleTypes: current.vehicleTypes.includes(type)
        ? current.vehicleTypes.filter((item) => item !== type)
        : [...current.vehicleTypes, type]
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setIsSubmitting(true);

    try {
      let result;
      if (isRegister) {
        const data = new FormData(event.currentTarget);
        data.set('role', form.role);
        data.set('vehicleTypes', JSON.stringify(form.vehicleTypes));
        result = await api.registerWorker(data);
      } else {
        result = await api.loginWorker({ role: form.role, email: form.email, password: form.password });
      }

      onLogin(result.user, result.token);
      setSuccess(result.message);
      navigate('/worker/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="auth-shell section-shell">
      <div className="auth-card worker-auth-card">
        <div className="eyebrow">Mechanic & delivery partner portal</div>
        <h2>{isRegister ? 'Join the DynaMech team' : 'Worker sign in'}</h2>
        <form className="auth-form" onSubmit={submit}>
          <label>
            <span>Worker role</span>
            <select name="role" value={form.role} onChange={setField}>
              <option value="mechanic">Mechanic</option>
              <option value="deliveryBoy">Delivery Boy</option>
            </select>
          </label>
          {isRegister && (
            <>
              <label><span>Full name</span><input name="name" value={form.name} onChange={setField} required /></label>
              <label><span>Phone number</span><input name="phone" type="tel" value={form.phone} onChange={setField} required /></label>
              <label><span>Address</span><textarea name="address" value={form.address} onChange={setField} required /></label>
            </>
          )}
          <label><span>Email</span><input name="email" type="email" autoComplete="username" value={form.email} onChange={setField} required /></label>
          <label><span>Password</span><input name="password" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} value={form.password} onChange={setField} minLength={8} required /></label>

          {isRegister && (
            <>
              <FileField label="Profile photo" name="profilePhoto" required accept="image/*" />
              <FileField label="Aadhaar or other identity proof" name="identityDocument" required />
              {form.role === 'mechanic' ? (
                <>
                  <fieldset className="worker-type-options">
                    <legend>Vehicle types you repair</legend>
                    {['Bike', 'Car'].map((type) => (
                      <label key={type}>
                        <input type="checkbox" checked={form.vehicleTypes.includes(type)} onChange={() => toggleVehicleType(type)} />
                        {type}
                      </label>
                    ))}
                  </fieldset>
                  <label><span>Repair skills (comma separated)</span><input name="skills" value={form.skills} onChange={setField} placeholder="Engine, brakes, battery" /></label>
                  <label><span>Years of experience</span><input name="experienceYears" type="number" min="0" max="60" value={form.experienceYears} onChange={setField} /></label>
                  <FileField label="Certificates" name="certificates" multiple />
                </>
              ) : (
                <>
                  <label><span>Vehicle details</span><input name="vehicleDetails" value={form.vehicleDetails} onChange={setField} placeholder="Vehicle model and registration number" required /></label>
                  <FileField label="Driving licence" name="drivingLicence" required />
                  <FileField label="Vehicle document" name="vehicleDocument" required />
                </>
              )}
            </>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}
          {success && <p className="form-success" role="status">{success}</p>}
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Please wait...' : isRegister ? 'Submit registration' : 'Sign in'}
          </button>
        </form>
        <p className="auth-footer"><Link to={`/forgot-password?role=${form.role}`}>Forgot password?</Link></p>
        <p className="auth-footer">
          {isRegister ? 'Already registered?' : 'New to DynaMech?'}{' '}
          <Link to={isRegister ? '/worker/login' : '/worker/register'}>{isRegister ? 'Sign in' : 'Apply as a worker'}</Link>
        </p>
      </div>
    </section>
  );
}
