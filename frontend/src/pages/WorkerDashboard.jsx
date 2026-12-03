import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Clock3, MapPin, Package, Star, Wrench } from 'lucide-react';
import { api } from '../services/api';

const mechanicTransitions = {
  Accepted: 'Mechanic on the way',
  'Mechanic on the way': 'Mechanic arrived',
  'Mechanic arrived': 'Repair in progress',
  'Repair in progress': 'Completed'
};

const deliveryTransitions = {
  'Delivery boy assigned': 'Accepted',
  Accepted: 'Picked up',
  'Picked up': 'Out for delivery',
  'Out for delivery': 'Delivered'
};

function isActiveJob(job, role) {
  const activeStatuses = role === 'mechanic'
    ? ['Accepted', 'Mechanic on the way', 'Mechanic arrived', 'Repair in progress']
    : ['Accepted', 'Picked up', 'Out for delivery'];
  return activeStatuses.includes(job.status);
}

export default function WorkerDashboard({ user }) {
  const [profile, setProfile] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [profileForm, setProfileForm] = useState({ name: '', phone: '', address: '' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState('');
  const lastLocationSent = useRef(0);
  const isMechanic = user.role === 'mechanic';

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const [worker, work, workerReviews] = await Promise.all([api.getWorkerProfile(), api.getWorkerJobs(), api.getWorkerReviews()]);
      setProfile(worker);
      setJobs(work.jobs);
      setReviews(workerReviews);
      setProfileForm({ name: worker.name || '', phone: worker.phone || '', address: worker.address || '' });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([api.getWorkerProfile(), api.getWorkerJobs(), api.getWorkerReviews()])
      .then(([worker, work, workerReviews]) => {
        if (!isCurrent) return;
        setProfile(worker);
        setJobs(work.jobs);
        setReviews(workerReviews);
        setProfileForm({ name: worker.name || '', phone: worker.phone || '', address: worker.address || '' });
      })
      .catch((requestError) => {
        if (isCurrent) setError(requestError.message);
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(loadDashboard, 30000);
    return () => window.clearInterval(intervalId);
  }, [loadDashboard]);

  const activeJobs = useMemo(() => jobs.filter((job) => isActiveJob(job, user.role)), [jobs, user.role]);

  useEffect(() => {
    if (!profile?.available || activeJobs.length === 0 || !navigator.geolocation) return undefined;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastLocationSent.current < 15000) return;
        lastLocationSent.current = now;
        api.shareWorkerLocation(position.coords.latitude, position.coords.longitude)
          .catch((requestError) => setError(requestError.message));
      },
      (locationError) => setError(`Location sharing failed: ${locationError.message}`),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeJobs.length, profile?.available]);

  const updateAvailability = async () => {
    if (!profile) return;
    setError('');
    try {
      const result = await api.setWorkerAvailability(!profile.available);
      setProfile((current) => ({ ...current, available: result.available }));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const updateJob = async (job, kind, status) => {
    const key = `${kind}-${job._id}-${status}`;
    setIsUpdating(key);
    setError('');
    try {
      await api.updateWorkerJob(kind, job._id, { status });
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsUpdating('');
    }
  };

  const openDocument = (filename) => {
    api.openWorkerDocument(user.role, profile._id, filename).catch((requestError) => setError(requestError.message));
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      const updated = await api.updateWorkerProfile(profileForm);
      setProfile(updated);
      setNotice('Profile updated.');
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.changePassword(passwordForm);
      setPasswordForm({ currentPassword: '', newPassword: '' });
      setNotice('Password changed.');
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const completed = jobs.filter((job) => job.status === (isMechanic ? 'Completed' : 'Delivered')).length;
  const pending = jobs.filter((job) => job.status === (isMechanic ? 'Pending' : 'Delivery boy assigned')).length;
  const active = activeJobs.length;
  const nextStatus = (job) => (isMechanic ? mechanicTransitions : deliveryTransitions)[job.status];

  return (
    <section className="section-shell worker-dashboard">
      <header className="dashboard-topbar">
        <div>
          <div className="eyebrow">{isMechanic ? 'Mechanic workspace' : 'Delivery partner workspace'}</div>
          <h2>Welcome, {profile?.name || user.name}</h2>
        </div>
        {profile?.approvalStatus === 'Approved' && (
          <button type="button" className={`btn ${profile.available ? 'btn-primary' : 'btn-secondary'}`} onClick={updateAvailability}>
            {profile.available ? 'Go offline' : 'Go online'}
          </button>
        )}
      </header>

      {profile?.approvalStatus !== 'Approved' && (
        <div className="worker-approval-notice" role="status">
          <Clock3 size={20} />
          <div>
            <strong>Registration {profile?.approvalStatus?.toLowerCase() || 'pending'}</strong>
            <p>{profile?.approvalStatus === 'Rejected' ? profile.rejectionReason || 'Please contact support for next steps.' : 'Your profile and documents are waiting for admin review. You cannot receive jobs until approved.'}</p>
          </div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {isLoading ? <p>Loading your workspace...</p> : (
        <>
          <div className="dashboard-cards">
            <article className="dash-card"><div className="tiny-label">Total {isMechanic ? 'requests' : 'deliveries'}</div><h3>{jobs.length}</h3></article>
            <article className="dash-card"><div className="tiny-label">New</div><h3>{pending}</h3></article>
            <article className="dash-card"><div className="tiny-label">Active</div><h3>{active}</h3></article>
            <article className="dash-card"><div className="tiny-label">Completed</div><h3>{completed}</h3></article>
            <article className="dash-card"><div className="tiny-label"><Star size={14} /> Rating</div><h3>{profile?.rating?.toFixed?.(1) || '0.0'}</h3></article>
          </div>

          <section className="timeline-box">
            <div className="dashboard-topbar">
              <h3>{isMechanic ? 'Repair requests' : 'Spare-parts deliveries'}</h3>
              <span className="worker-availability"><span className={profile?.available ? 'available-dot online' : 'available-dot'} />{profile?.available ? 'Online' : 'Offline'}</span>
            </div>
            {!jobs.length && <p>No requests yet. Approved workers will see new work here.</p>}
            <div className="worker-job-list">
              {jobs.map((job) => {
                const next = nextStatus(job);
                const jobKind = isMechanic ? 'repair' : 'delivery';
                const isNew = isMechanic && (
                  (job.status === 'Pending' && !job.assignedMechanic) ||
                  (job.status === 'Assigned' && String(job.assignedMechanic) === String(user.id || user._id))
                );
                const customerName = job.customerId?.name || job.customerEmail || 'Customer';
                const customerPhone = job.customerId?.phone || '';
                return (
                  <article className="worker-job-card" key={job._id}>
                    <div className="worker-job-head">
                      <div className="worker-job-icon">{isMechanic ? <Wrench size={19} /> : <Package size={19} />}</div>
                      <div className="worker-job-title">
                        <strong>{isMechanic ? `${job.vehicle} repair` : job.partName}</strong>
                        <span><Clock3 size={13} /> {job.status}</span>
                      </div>
                      <span className="admin-status">{isMechanic ? job.urgency || 'Routine' : `${job.quantity} item(s)`}</span>
                    </div>
                    <div className="worker-job-details">
                      <p><strong>Customer:</strong> {customerName}{customerPhone ? ` · ${customerPhone}` : ''}</p>
                      <p><MapPin size={14} /> {isMechanic ? job.location : job.deliveryAddress || 'Delivery address not provided'}</p>
                      <p>{isMechanic ? job.problem : `Order total: ₹${job.totalPrice}`}</p>
                    </div>
                    <div className="worker-job-actions">
                      {isNew && (
                        <>
                          <button type="button" className="btn btn-primary small" disabled={!profile?.available || Boolean(isUpdating)} onClick={() => updateJob(job, jobKind, 'Accepted')}>
                            <Check size={14} /> Accept
                          </button>
                          <button type="button" className="btn btn-secondary small" disabled={Boolean(isUpdating)} onClick={() => updateJob(job, jobKind, 'Rejected')}>Decline</button>
                        </>
                      )}
                      {next && !isNew && (
                        <button type="button" className="btn btn-primary small" disabled={Boolean(isUpdating)} onClick={() => updateJob(job, jobKind, next)}>
                          {isUpdating.includes(job._id) ? 'Updating...' : `Mark ${next}`}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
          <div className="customer-activity-grid worker-settings-grid">
            <section className="customer-panel">
              <h3>Profile and settings</h3>
              <form className="auth-form" onSubmit={saveProfile}>
                <label><span>Full name</span><input value={profileForm.name} onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })} required /></label>
                <label><span>Phone</span><input type="tel" value={profileForm.phone} onChange={(event) => setProfileForm({ ...profileForm, phone: event.target.value })} required /></label>
                <label><span>Address</span><textarea value={profileForm.address} onChange={(event) => setProfileForm({ ...profileForm, address: event.target.value })} required /></label>
                <button className="btn btn-primary small">Save profile</button>
              </form>
              <h4>Uploaded documents</h4>
              <div className="document-actions">
                {profile?.profilePhoto && <button type="button" onClick={() => openDocument(profile.profilePhoto)}>Profile photo</button>}
                {profile?.identityDocument && <button type="button" onClick={() => openDocument(profile.identityDocument)}>Identity proof</button>}
                {profile?.certificates?.map((filename) => <button key={filename} type="button" onClick={() => openDocument(filename)}>Certificate</button>)}
                {profile?.drivingLicence && <button type="button" onClick={() => openDocument(profile.drivingLicence)}>Driving licence</button>}
                {profile?.vehicleDocument && <button type="button" onClick={() => openDocument(profile.vehicleDocument)}>Vehicle document</button>}
              </div>
              <h4>Change password</h4>
              <form className="auth-form" onSubmit={savePassword}>
                <label><span>Current password</span><input type="password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} required /></label>
                <label><span>New password</span><input type="password" minLength={8} value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} required /></label>
                <button className="btn btn-secondary small">Change password</button>
              </form>
            </section>
            <section className="customer-panel">
              <h3>Customer reviews</h3>
              {reviews.map((review) => <article className="activity-card" key={review._id}><strong>{review.customer?.name || 'Customer'} · {'★'.repeat(review.rating)}</strong><p>{review.review || 'No written comment.'}</p><small>{new Date(review.createdAt).toLocaleDateString()}</small></article>)}
              {!reviews.length && <p>No customer reviews yet.</p>}
            </section>
          </div>
          <div className="quick-links"><Link to="/worker/login">Worker account</Link></div>
        </>
      )}
    </section>
  );
}
