import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CarFront, MapPin, Package, Plus, Wrench } from 'lucide-react';
import { api } from '../services/api';
import { loadRazorpay } from '../services/razorpay';

const tabs = ['Overview', 'My vehicles', 'Bookings & orders', 'Profile & support'];

function Status({ value }) {
  const className = value?.toLowerCase().replace(/[^a-z]+/g, '-') || 'unknown';
  return <span className={`admin-status ${className}`}>{value || 'Pending'}</span>;
}

function MapLink({ location }) {
  if (!location || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude)) return null;
  const { latitude, longitude } = location;
  return (
    <a className="text-link" href={`https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`} target="_blank" rel="noreferrer">
      <MapPin size={14} /> View live location
    </a>
  );
}

export default function Dashboard({ user, onLogin }) {
  const [dashboard, setDashboard] = useState(null);
  const [payments, setPayments] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [tab, setTab] = useState('Overview');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [vehicleForm, setVehicleForm] = useState({ name: '', model: '', registrationNumber: '', vehicleType: 'Bike' });
  const [editingVehicleId, setEditingVehicleId] = useState('');
  const [profileForm, setProfileForm] = useState({ name: user.name || '', email: user.email || '', phone: user.phone || '' });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [complaintForm, setComplaintForm] = useState({ subject: '', description: '', aboutRole: 'platform' });
  const [reviewForm, setReviewForm] = useState({ rating: 5, review: '' });
  const [activeReview, setActiveReview] = useState(null);
  const [payingRepairId, setPayingRepairId] = useState('');

  const loadDashboard = useCallback(async () => {
    setError('');
    try {
      const [data, paymentRows, reviewRows, complaintRows] = await Promise.all([
        api.getCustomerDashboard(),
        api.listPayments(),
        api.listReviews(),
        api.listComplaints()
      ]);
      setDashboard(data);
      setPayments(paymentRows);
      setReviews(reviewRows);
      setComplaints(complaintRows);
      setProfileForm({ name: data.customer.name, email: data.customer.email, phone: data.customer.phone || '' });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([
      api.getCustomerDashboard(),
      api.listPayments(),
      api.listReviews(),
      api.listComplaints()
    ]).then(([data, paymentRows, reviewRows, complaintRows]) => {
      if (!isCurrent) return;
      setDashboard(data);
      setPayments(paymentRows);
      setReviews(reviewRows);
      setComplaints(complaintRows);
      setProfileForm({ name: data.customer.name, email: data.customer.email, phone: data.customer.phone || '' });
    }).catch((requestError) => {
      if (isCurrent) setError(requestError.message);
    }).finally(() => {
      if (isCurrent) setIsLoading(false);
    });

    return () => {
      isCurrent = false;
    };
  }, []);

  const hasActiveRequests = dashboard?.repairRequests?.some((request) =>
    ['Assigned', 'Accepted', 'Mechanic on the way', 'Mechanic arrived', 'Repair in progress'].includes(request.status)
  ) || dashboard?.orders?.some((order) =>
    ['Confirmed', 'Delivery boy assigned', 'Accepted', 'Picked up', 'Out for delivery'].includes(order.status)
  );

  useEffect(() => {
    if (!hasActiveRequests) return undefined;
    const intervalId = window.setInterval(loadDashboard, 15000);
    return () => window.clearInterval(intervalId);
  }, [hasActiveRequests, loadDashboard]);

  const submit = async (action, successMessage) => {
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(successMessage);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const submitReview = (job) => {
    const payload = activeReview.kind === 'repair'
      ? { repairRequestId: job._id, ...reviewForm }
      : { orderId: job._id, ...reviewForm };
    submit(() => api.createReview(payload), 'Thank you for your feedback.');
    setActiveReview(null);
    setReviewForm({ rating: 5, review: '' });
  };

  const payRepair = async (request, method) => {
    setError('');
    setNotice('');
    setPayingRepairId(request._id);
    try {
      if (method === 'COD') {
        await api.createRepairCodPayment(request._id);
        setNotice('Cash payment selected. The admin will confirm payment after collection.');
        await loadDashboard();
        setPayingRepairId('');
        return;
      }

      const order = await api.createRepairRazorpayOrder(request._id);
      await loadRazorpay();
      if (!window.Razorpay) throw new Error('Online payment is unavailable right now');
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'DynaMech',
        description: 'Repair service payment',
        order_id: order.orderId,
        prefill: {
          name: order.customer.name,
          email: order.customer.email,
          contact: order.customer.phone
        },
        handler: async (response) => {
          try {
            await api.verifyRazorpayPayment(response);
            setNotice('Repair payment confirmed.');
            await loadDashboard();
          } catch (requestError) {
            setError(requestError.message);
          } finally {
            setPayingRepairId('');
          }
        },
        modal: { ondismiss: () => setPayingRepairId('') }
      });
      checkout.on('payment.failed', (response) => {
        setError(response.error?.description || 'Payment failed. Please try again or choose Cash on Delivery.');
        setPayingRepairId('');
      });
      checkout.open();
    } catch (requestError) {
      setError(requestError.message);
      setPayingRepairId('');
    }
  };

  const metrics = dashboard?.metrics || {};
  const customer = dashboard?.customer || user;

  return (
    <section className="section-shell dashboard-shell customer-dashboard">
      <div className="dashboard-topbar">
        <div>
          <div className="eyebrow">Customer dashboard</div>
          <h2>Welcome back, {customer.name}!</h2>
        </div>
        <div className="hero-actions">
          <Link to="/service-request" className="btn btn-primary small"><Wrench size={15} /> Book a mechanic</Link>
          <Link to="/spare-parts" className="btn btn-secondary small"><Package size={15} /> Browse parts</Link>
        </div>
      </div>

      <nav className="customer-tabs" aria-label="Customer dashboard sections">
        {tabs.map((item) => (
          <button type="button" className={tab === item ? 'customer-tab active' : 'customer-tab'} key={item} onClick={() => setTab(item)}>
            {item}
          </button>
        ))}
      </nav>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {isLoading ? <p>Loading your dashboard...</p> : (
        <>
          {tab === 'Overview' && (
            <>
              <div className="dashboard-cards customer-metrics">
                <article className="dash-card"><div className="tiny-label">Repair bookings</div><h3>{metrics.totalRepairBookings || 0}</h3></article>
                <article className="dash-card"><div className="tiny-label">Pending requests</div><h3>{metrics.pendingRequests || 0}</h3></article>
                <article className="dash-card"><div className="tiny-label">Ongoing services</div><h3>{metrics.ongoingServices || 0}</h3></article>
                <article className="dash-card"><div className="tiny-label">Completed services</div><h3>{metrics.completedServices || 0}</h3></article>
                <article className="dash-card"><div className="tiny-label">Spare-parts orders</div><h3>{metrics.sparePartsOrders || 0}</h3></article>
              </div>
              <div className="dashboard-cards customer-shortcuts">
                <article className="dash-panel"><div className="panel-header"><CarFront size={18} /> My vehicles</div><p>{customer.vehicles?.length || 0} vehicle(s) saved</p><button className="text-link button-link" type="button" onClick={() => setTab('My vehicles')}>Manage vehicles <ArrowRight size={14} /></button></article>
                <article className="dash-panel"><div className="panel-header"><Package size={18} /> Payments</div><p>{payments.length} payment record(s)</p><button className="text-link button-link" type="button" onClick={() => setTab('Bookings & orders')}>View orders and payments <ArrowRight size={14} /></button></article>
              </div>
            </>
          )}

          {tab === 'My vehicles' && (
            <section className="customer-panel">
              <h3>My vehicles</h3>
              <form className="vehicle-form" onSubmit={(event) => {
                event.preventDefault();
                submit(async () => {
                  if (editingVehicleId) await api.updateVehicle(editingVehicleId, vehicleForm);
                  else await api.addVehicle(vehicleForm);
                  setVehicleForm({ name: '', model: '', registrationNumber: '', vehicleType: 'Bike' });
                  setEditingVehicleId('');
                }, editingVehicleId ? 'Vehicle updated.' : 'Vehicle added.');
              }}>
                <label><span>Vehicle name</span><input value={vehicleForm.name} onChange={(event) => setVehicleForm({ ...vehicleForm, name: event.target.value })} placeholder="Daily commuter" required /></label>
                <label><span>Make and model</span><input value={vehicleForm.model} onChange={(event) => setVehicleForm({ ...vehicleForm, model: event.target.value })} placeholder="Honda Activa" required /></label>
                <label><span>Registration number</span><input value={vehicleForm.registrationNumber} onChange={(event) => setVehicleForm({ ...vehicleForm, registrationNumber: event.target.value })} required /></label>
                <label><span>Vehicle type</span><select value={vehicleForm.vehicleType} onChange={(event) => setVehicleForm({ ...vehicleForm, vehicleType: event.target.value })}><option>Bike</option><option>Car</option></select></label>
                <button className="btn btn-primary small"><Plus size={15} /> {editingVehicleId ? 'Save vehicle' : 'Add vehicle'}</button>
                {editingVehicleId && <button className="btn btn-secondary small" type="button" onClick={() => { setEditingVehicleId(''); setVehicleForm({ name: '', model: '', registrationNumber: '', vehicleType: 'Bike' }); }}>Cancel edit</button>}
              </form>
              <div className="vehicle-list">
                {(customer.vehicles || []).map((vehicle) => (
                  <article className="vehicle-card" key={vehicle._id}>
                    <CarFront size={20} />
                    <div><strong>{vehicle.name} · {vehicle.model}</strong><span>{vehicle.vehicleType} · {vehicle.registrationNumber}</span></div>
                    <button className="btn btn-secondary small" type="button" onClick={() => {
                      setEditingVehicleId(vehicle._id);
                      setVehicleForm({ name: vehicle.name, model: vehicle.model, registrationNumber: vehicle.registrationNumber, vehicleType: vehicle.vehicleType });
                    }}>Edit</button>
                    <button className="btn btn-secondary small" type="button" onClick={() => submit(() => api.deleteVehicle(vehicle._id), 'Vehicle removed.')}>Remove</button>
                  </article>
                ))}
                {!customer.vehicles?.length && <p>No vehicles saved yet.</p>}
              </div>
            </section>
          )}

          {tab === 'Bookings & orders' && (
            <div className="customer-activity-grid">
              <section className="customer-panel">
                <h3>Repair bookings</h3>
                {(dashboard.repairRequests || []).map((request) => (
                  <article className="activity-card" key={request._id}>
                    <div className="activity-card-head"><strong>{request.vehicle}</strong><Status value={request.status} /></div>
                    <p>{request.category ? `${request.category}: ` : ''}{request.problem}</p>
                    <p><MapPin size={14} /> {request.location}</p>
                    {request.assignedMechanic && <p>Mechanic: {request.assignedMechanic.name} · {request.assignedMechanic.phone}</p>}
                    {request.estimatedCost > 0 && <p>Estimate: ₹{request.estimatedCost} · Payment: {request.paymentStatus}</p>}
                    <MapLink location={request.assignedMechanic?.currentLocation} />
                    {request.statusHistory?.length > 0 && <div className="status-history">{request.statusHistory.map((entry, index) => <span key={`${entry.status}-${index}`}>{entry.status}</span>)}</div>}
                    <div className="activity-actions">
                      {['Pending', 'Assigned'].includes(request.status) && <button className="btn btn-secondary small" type="button" onClick={() => submit(() => api.cancelRepairRequest(request._id), 'Repair request cancelled.')}>Cancel request</button>}
                      {request.estimatedCost > 0 && request.paymentStatus === 'Pending' && request.paymentMethod === 'COD' && <span>Cash payment awaiting confirmation</span>}
                      {request.estimatedCost > 0 && request.paymentStatus === 'Pending' && request.paymentMethod !== 'COD' && <><button className="btn btn-primary small" type="button" disabled={Boolean(payingRepairId)} onClick={() => payRepair(request, 'Razorpay')}>{payingRepairId === request._id ? 'Processing...' : 'Pay online'}</button>{!request.paymentReference && <button className="btn btn-secondary small" type="button" disabled={Boolean(payingRepairId)} onClick={() => payRepair(request, 'COD')}>Cash on Delivery</button>}</>}
                      {request.status === 'Completed' && <button className="btn btn-primary small" type="button" onClick={() => setActiveReview({ kind: 'repair', job: request })}>Rate mechanic</button>}
                    </div>
                  </article>
                ))}
                {!dashboard.repairRequests?.length && <p>No repair bookings yet.</p>}
              </section>
              <section className="customer-panel">
                <h3>Spare-parts orders</h3>
                {(dashboard.orders || []).map((order) => (
                  <article className="activity-card" key={order._id}>
                    <div className="activity-card-head"><strong>{order.partName} × {order.quantity}</strong><Status value={order.status} /></div>
                    <p>₹{order.totalPrice} · {order.paymentMethod || 'COD'}</p>
                    <p>{order.deliveryAddress || 'Delivery address not set'}</p>
                    {order.assignedDeliveryBoy && <p>Delivery partner: {order.assignedDeliveryBoy.name} · {order.assignedDeliveryBoy.phone}</p>}
                    <MapLink location={order.assignedDeliveryBoy?.currentLocation} />
                    {order.statusHistory?.length > 0 && <div className="status-history">{order.statusHistory.map((entry, index) => <span key={`${entry.status}-${index}`}>{entry.status}</span>)}</div>}
                    <div className="activity-actions">
                      {order.status === 'Pending' && <button className="btn btn-secondary small" type="button" onClick={() => submit(() => api.cancelOrder(order._id), 'Order cancelled.')}>Cancel order</button>}
                      {order.status === 'Delivered' && <button className="btn btn-primary small" type="button" onClick={() => setActiveReview({ kind: 'order', job: order })}>Rate delivery</button>}
                    </div>
                  </article>
                ))}
                {!dashboard.orders?.length && <p>No spare-parts orders yet.</p>}
                <h4>Payment history</h4>
                {payments.map((payment) => <p className="payment-row" key={payment._id}>{payment.repairRequest ? `${payment.repairRequest.vehicle} repair` : payment.lineItems?.map((item) => item.partName).join(', ') || 'Spare-parts order'} · ₹{payment.amount} · {payment.method} · <Status value={payment.status} /></p>)}
              </section>
            </div>
          )}

          {tab === 'Profile & support' && (
            <div className="customer-activity-grid">
              <section className="customer-panel">
                <h3>Profile settings</h3>
                <form className="auth-form" onSubmit={(event) => {
                  event.preventDefault();
                  submit(async () => {
                    const result = await api.updateCustomerProfile(profileForm);
                    if (result.token) onLogin(result.customer, result.token);
                  }, 'Profile updated.');
                }}>
                  <label><span>Name</span><input value={profileForm.name} onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })} required /></label>
                  <label><span>Email</span><input type="email" value={profileForm.email} onChange={(event) => setProfileForm({ ...profileForm, email: event.target.value })} required /></label>
                  <label><span>Phone</span><input type="tel" value={profileForm.phone} onChange={(event) => setProfileForm({ ...profileForm, phone: event.target.value })} /></label>
                  <button className="btn btn-primary small">Save profile</button>
                </form>
                <h4>Change password</h4>
                <form className="auth-form" onSubmit={(event) => {
                  event.preventDefault();
                  submit(async () => {
                    await api.changePassword(passwordForm);
                    setPasswordForm({ currentPassword: '', newPassword: '' });
                  }, 'Password changed.');
                }}>
                  <label><span>Current password</span><input type="password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} required /></label>
                  <label><span>New password</span><input type="password" minLength={8} value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} required /></label>
                  <button className="btn btn-secondary small">Change password</button>
                </form>
              </section>
              <section className="customer-panel">
                <h3>Customer support</h3>
                <form className="auth-form" onSubmit={(event) => {
                  event.preventDefault();
                  submit(async () => {
                    await api.createComplaint(complaintForm);
                    setComplaintForm({ subject: '', description: '', aboutRole: 'platform' });
                  }, 'Complaint submitted.');
                }}>
                  <label><span>Issue type</span><select value={complaintForm.aboutRole} onChange={(event) => setComplaintForm({ ...complaintForm, aboutRole: event.target.value })}><option value="platform">Platform</option><option value="mechanic">Mechanic</option><option value="deliveryBoy">Delivery boy</option><option value="order">Order</option></select></label>
                  <label><span>Subject</span><input value={complaintForm.subject} onChange={(event) => setComplaintForm({ ...complaintForm, subject: event.target.value })} required /></label>
                  <label><span>Details</span><textarea value={complaintForm.description} onChange={(event) => setComplaintForm({ ...complaintForm, description: event.target.value })} required /></label>
                  <button className="btn btn-primary small">Submit complaint</button>
                </form>
                <h4>My complaints</h4>
                {complaints.map((complaint) => <p className="payment-row" key={complaint._id}>{complaint.subject} · <Status value={complaint.status} /></p>)}
                <h4>My reviews</h4>
                {reviews.map((review) => <p className="payment-row" key={review._id}>{'★'.repeat(review.rating)} {review.review || 'No written comment'}</p>)}
              </section>
            </div>
          )}
        </>
      )}

      {activeReview && (
        <div className="profile-overlay">
          <form className="profile-dialog auth-form" onSubmit={(event) => { event.preventDefault(); submitReview(activeReview.job); }}>
            <button type="button" className="profile-close" aria-label="Close review form" onClick={() => setActiveReview(null)}>×</button>
            <h3>Rate your service</h3>
            <label><span>Rating</span><select value={reviewForm.rating} onChange={(event) => setReviewForm({ ...reviewForm, rating: Number(event.target.value) })}><option value={5}>5 - Excellent</option><option value={4}>4 - Good</option><option value={3}>3 - Okay</option><option value={2}>2 - Poor</option><option value={1}>1 - Bad</option></select></label>
            <label><span>Feedback</span><textarea value={reviewForm.review} onChange={(event) => setReviewForm({ ...reviewForm, review: event.target.value })} /></label>
            <button className="btn btn-primary">Submit review</button>
          </form>
        </div>
      )}
    </section>
  );
}
