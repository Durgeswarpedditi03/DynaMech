import { Fragment, useEffect, useState } from 'react';
import {
  Activity, ClipboardList, CreditCard, LogOut, MapPinned, MessageSquareWarning,
  Package, Star, Users, Wrench
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';

const navigation = [
  { label: 'Overview', icon: Activity },
  { label: 'Customers', icon: Users },
  { label: 'Mechanics', icon: Wrench },
  { label: 'Delivery boys', icon: Package },
  { label: 'Repair requests', icon: ClipboardList },
  { label: 'Spare parts', icon: Package },
  { label: 'Orders', icon: ClipboardList },
  { label: 'Live tracking', icon: MapPinned },
  { label: 'Ratings', icon: Star },
  { label: 'Payments', icon: CreditCard },
  { label: 'Complaints', icon: MessageSquareWarning },
  { label: 'Settings', icon: Wrench }
];

const metrics = [
  ['customers', 'Customers', Users],
  ['mechanics', 'Mechanics', Wrench],
  ['deliveryBoys', 'Delivery boys', Package],
  ['repairRequests', 'Repair requests', ClipboardList],
  ['sparePartsOrders', 'Spare-parts orders', Package],
  ['pendingRequests', 'Pending requests', Activity],
  ['completedRequests', 'Completed requests', ClipboardList]
];

function StatusBadge({ status }) {
  const statusClass = status?.toLowerCase().replace(/[^a-z]+/g, '-') || 'unknown';
  return <span className={`admin-status ${statusClass}`}>{status || 'Unknown'}</span>;
}

function Table({ headings, children }) {
  return <div className="admin-table-wrap"><table className="admin-table"><thead><tr>{headings.map((heading) => <th key={heading}>{heading}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export default function AdminDashboard({ user, onLogout, onLogin }) {
  const [section, setSection] = useState('Overview');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [mechanicAssignments, setMechanicAssignments] = useState({});
  const [repairQuotes, setRepairQuotes] = useState({});
  const [deliveryAssignments, setDeliveryAssignments] = useState({});
  const [partEdits, setPartEdits] = useState({});
  const [newPart, setNewPart] = useState({ partName: '', description: '', price: '', quantity: '', imageUrl: '' });
  const [profileForm, setProfileForm] = useState({ name: user.name, email: user.email });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '' });
  const [complaintEdits, setComplaintEdits] = useState({});
  const [customerDetail, setCustomerDetail] = useState(null);

  const loadSection = async (target) => {
    setError('');
    setIsLoading(true);
    try {
      let result;
      if (target === 'Overview') result = await api.getAdminDashboard();
      else if (target === 'Customers') result = await api.listAdminCustomers();
      else if (target === 'Mechanics') result = await api.listAdminWorkers('mechanic');
      else if (target === 'Delivery boys') result = await api.listAdminWorkers('deliveryBoy');
      else if (target === 'Repair requests') {
        const [requests, mechanics] = await Promise.all([api.listAdminRepairs(), api.listAdminWorkers('mechanic')]);
        result = { requests, mechanics: mechanics.filter((worker) => worker.approvalStatus === 'Approved' || worker.verified) };
      } else if (target === 'Spare parts') result = await api.listSpareParts();
      else if (target === 'Orders') {
        const [orders, deliveryBoys] = await Promise.all([api.listAdminOrders(), api.listAdminWorkers('deliveryBoy')]);
        result = { orders, deliveryBoys: deliveryBoys.filter((worker) => worker.approvalStatus === 'Approved') };
      } else if (target === 'Live tracking') result = await api.getAdminLocations();
      else if (target === 'Ratings') result = await api.listAdminRatings();
      else if (target === 'Payments') result = await api.listAdminPayments();
      else if (target === 'Complaints') result = await api.listAdminComplaints();
      else if (target === 'Settings') result = await api.getAdminProfile();
      setData(result);
      if (target === 'Settings' && result) setProfileForm({ name: result.name, email: result.email });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isCurrent = true;
    api.getAdminDashboard()
      .then((result) => { if (isCurrent) setData(result); })
      .catch((requestError) => { if (isCurrent) setError(requestError.message); })
      .finally(() => { if (isCurrent) setIsLoading(false); });
    return () => { isCurrent = false; };
  }, []);

  useEffect(() => {
    if (section !== 'Live tracking') return undefined;
    const intervalId = window.setInterval(() => {
      api.getAdminLocations()
        .then(setData)
        .catch((requestError) => setError(requestError.message));
    }, 15000);
    return () => window.clearInterval(intervalId);
  }, [section]);

  const runAction = async (action, message) => {
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(message);
      await loadSection(section);
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const selectSection = (nextSection) => {
    setSection(nextSection);
    setNotice('');
    loadSection(nextSection);
  };

  const openDocument = (role, worker, filename) => {
    if (filename) api.openWorkerDocument(role, worker._id, filename).catch((requestError) => setError(requestError.message));
  };

  const toggleCustomerDetails = async (customerId) => {
    if (customerDetail?.customer?._id === customerId) {
      setCustomerDetail(null);
      return;
    }
    setError('');
    try {
      setCustomerDetail(await api.getAdminCustomerDetails(customerId));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const renderOverview = () => (
    <>
      <section className="admin-metrics" aria-label="Platform metrics">
        {metrics.map(([key, label, Icon]) => (
          <article className="admin-metric-card" key={key}>
            <div className="admin-metric-icon"><Icon size={19} /></div>
            <span>{label}</span>
            <strong>{data?.metrics?.[key] ?? '—'}</strong>
          </article>
        ))}
      </section>
      <div className="admin-tables">
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><div className="eyebrow">Latest activity</div><h2>Repair requests</h2></div></div>
          {data?.recentRepairs?.length ? <Table headings={['Customer', 'Vehicle', 'Issue', 'Status']}>
            {data.recentRepairs.map((request) => <tr key={request._id}><td>{request.customerEmail}</td><td>{request.vehicle}</td><td>{request.problem}</td><td><StatusBadge status={request.status} /></td></tr>)}
          </Table> : <p className="admin-empty">No repair requests yet.</p>}
        </section>
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><div className="eyebrow">Latest activity</div><h2>Spare-parts orders</h2></div></div>
          {data?.recentOrders?.length ? <Table headings={['Customer', 'Part', 'Qty', 'Total', 'Status']}>
            {data.recentOrders.map((order) => <tr key={order._id}><td>{order.customerEmail}</td><td>{order.partName}</td><td>{order.quantity}</td><td>₹{order.totalPrice}</td><td><StatusBadge status={order.status} /></td></tr>)}
          </Table> : <p className="admin-empty">No orders yet.</p>}
        </section>
      </div>
    </>
  );

  const renderCustomers = () => data?.length ? (
    <Table headings={['Customer', 'Email', 'Phone', 'Vehicles', 'Status', 'Action']}>
      {data.map((customer) => (
        <Fragment key={customer._id}>
          <tr>
            <td>{customer.name}</td><td>{customer.email}</td><td>{customer.phone || '—'}</td><td>{customer.vehicles?.length || 0}</td>
            <td><StatusBadge status={customer.active === false ? 'Blocked' : 'Active'} /></td>
            <td className="admin-actions">
              <button className="btn btn-secondary small" type="button" onClick={() => toggleCustomerDetails(customer._id)}>{customerDetail?.customer?._id === customer._id ? 'Hide details' : 'View details'}</button>
              <button className="btn btn-secondary small" type="button" onClick={() => runAction(() => api.updateAdminCustomerStatus(customer._id, customer.active === false), customer.active === false ? 'Customer activated.' : 'Customer blocked.')}>{customer.active === false ? 'Activate' : 'Block'}</button>
            </td>
          </tr>
          {customerDetail?.customer?._id === customer._id && <tr key={`${customer._id}-details`}><td className="customer-detail-cell" colSpan="6"><div className="customer-detail-panel">
            <strong>Vehicles</strong>
            <p>{customerDetail.customer.vehicles?.length ? customerDetail.customer.vehicles.map((vehicle) => `${vehicle.name} ${vehicle.model} (${vehicle.registrationNumber})`).join(' · ') : 'No vehicles registered.'}</p>
            <strong>Recent repairs</strong>
            <p>{customerDetail.repairRequests?.length ? customerDetail.repairRequests.map((request) => `${request.vehicle}: ${request.status}`).join(' · ') : 'No repair history.'}</p>
            <strong>Recent orders</strong>
            <p>{customerDetail.orders?.length ? customerDetail.orders.map((order) => `${order.partName} × ${order.quantity} · ₹${order.totalPrice} · ${order.status}`).join(' · ') : 'No order history.'}</p>
          </div></td></tr>}
        </Fragment>
      ))}
    </Table>
  ) : <p className="admin-empty">No customers found.</p>;

  const renderWorkers = (role) => data?.length ? (
    <Table headings={['Worker', 'Contact', 'Role details', 'Approval', 'Documents', 'Action']}>
      {data.map((worker) => (
        <tr key={worker._id}>
          <td>{worker.name}<small className="table-subtext">{worker.email}</small></td>
          <td>{worker.phone}<small className="table-subtext">{worker.address}</small></td>
          <td>{role === 'mechanic' ? `${worker.vehicleTypes?.join(', ') || '—'} · ${worker.experienceYears || 0} years` : worker.vehicleDetails}</td>
          <td><StatusBadge status={worker.approvalStatus || (worker.verified ? 'Approved' : 'Pending')} /></td>
          <td className="document-actions">
            {worker.profilePhoto && <button type="button" onClick={() => openDocument(role, worker, worker.profilePhoto)}>Photo</button>}
            {worker.identityDocument && <button type="button" onClick={() => openDocument(role, worker, worker.identityDocument)}>ID</button>}
            {worker.drivingLicence && <button type="button" onClick={() => openDocument(role, worker, worker.drivingLicence)}>Licence</button>}
            {worker.vehicleDocument && <button type="button" onClick={() => openDocument(role, worker, worker.vehicleDocument)}>Vehicle proof</button>}
            {worker.certificates?.map((filename) => <button key={filename} type="button" onClick={() => openDocument(role, worker, filename)}>Certificate</button>)}
          </td>
          <td className="admin-actions">
            <button type="button" className="btn btn-primary small" onClick={() => runAction(() => api.updateWorkerApproval(role, worker._id, 'Approved'), 'Worker approved.')}>Approve</button>
            <button type="button" className="btn btn-secondary small" onClick={() => runAction(() => api.updateWorkerApproval(role, worker._id, 'Rejected'), 'Worker rejected.')}>Reject</button>
          </td>
        </tr>
      ))}
    </Table>
  ) : <p className="admin-empty">No {role === 'mechanic' ? 'mechanics' : 'delivery boys'} registered yet.</p>;

  const renderRepairs = () => data?.requests?.length ? (
    <Table headings={['Customer', 'Vehicle / issue', 'Location', 'Status', 'Estimate / payment', 'Assign mechanic']}>
      {data.requests.map((request) => (
        <tr key={request._id}>
          <td>{request.customerId?.name || request.customerEmail}<small className="table-subtext">{request.customerId?.phone}</small></td>
          <td>{request.vehicle}<small className="table-subtext">{request.problem}</small></td>
          <td>{request.location}</td><td><StatusBadge status={request.status} /></td>
          <td className="admin-assign-cell">
            <label className="compact-label">₹<input aria-label={`Estimate for ${request.vehicle}`} type="number" min="1" value={repairQuotes[request._id] ?? request.estimatedCost ?? ''} onChange={(event) => setRepairQuotes({ ...repairQuotes, [request._id]: event.target.value })} /></label>
            <small>{request.paymentStatus || 'Not quoted'}</small>
            <button className="btn btn-secondary small" type="button" disabled={!repairQuotes[request._id] && !request.estimatedCost} onClick={() => runAction(() => api.quoteRepairRequest(request._id, Number(repairQuotes[request._id] ?? request.estimatedCost)), 'Repair estimate saved.')}>Save quote</button>
          </td>
          <td className="admin-assign-cell">
            <select value={mechanicAssignments[request._id] || request.assignedMechanic?._id || ''} onChange={(event) => setMechanicAssignments({ ...mechanicAssignments, [request._id]: event.target.value })}>
              <option value="">Select mechanic</option>
              {data.mechanics.map((mechanic) => <option value={mechanic._id} key={mechanic._id}>{mechanic.name} ({mechanic.vehicleTypes?.join('/')})</option>)}
            </select>
            <button className="btn btn-primary small" type="button" disabled={!mechanicAssignments[request._id] && !request.assignedMechanic} onClick={() => runAction(() => api.assignMechanic(request._id, mechanicAssignments[request._id] || request.assignedMechanic?._id), 'Mechanic assigned.')}>Assign</button>
          </td>
        </tr>
      ))}
    </Table>
  ) : <p className="admin-empty">No repair requests yet.</p>;

  const renderOrders = () => data?.orders?.length ? (
    <Table headings={['Customer', 'Item', 'Delivery address', 'Status', 'Assign delivery']}>
      {data.orders.map((order) => (
        <tr key={order._id}>
          <td>{order.customerEmail}</td><td>{order.partName} × {order.quantity}<small className="table-subtext">₹{order.totalPrice}</small></td>
          <td>{order.deliveryAddress || 'Address not provided'}</td><td><StatusBadge status={order.status} /></td>
          <td className="admin-assign-cell">
            <select value={deliveryAssignments[order._id] || order.assignedDeliveryBoy?._id || ''} onChange={(event) => setDeliveryAssignments({ ...deliveryAssignments, [order._id]: event.target.value })}>
              <option value="">Select delivery boy</option>
              {data.deliveryBoys.map((worker) => <option value={worker._id} key={worker._id}>{worker.name}</option>)}
            </select>
            <button className="btn btn-primary small" type="button" disabled={!deliveryAssignments[order._id] && !order.assignedDeliveryBoy} onClick={() => runAction(() => api.assignDeliveryBoy(order._id, deliveryAssignments[order._id] || order.assignedDeliveryBoy?._id), 'Delivery partner assigned.')}>Assign</button>
          </td>
        </tr>
      ))}
    </Table>
  ) : <p className="admin-empty">No orders yet.</p>;

  const renderParts = () => (
    <>
      <form className="admin-part-form" onSubmit={(event) => {
        event.preventDefault();
        runAction(async () => {
          await api.createSparePart({ ...newPart, price: Number(newPart.price), quantity: Number(newPart.quantity) });
          setNewPart({ partName: '', description: '', price: '', quantity: '', imageUrl: '' });
        }, 'Spare part added.');
      }}>
        <input aria-label="Part name" placeholder="Part name" value={newPart.partName} onChange={(event) => setNewPart({ ...newPart, partName: event.target.value })} required />
        <input aria-label="Description" placeholder="Description" value={newPart.description} onChange={(event) => setNewPart({ ...newPart, description: event.target.value })} required />
        <input aria-label="Image URL" type="url" placeholder="Product image URL (optional)" value={newPart.imageUrl} onChange={(event) => setNewPart({ ...newPart, imageUrl: event.target.value })} />
        <input aria-label="Price" type="number" min="0" placeholder="Price" value={newPart.price} onChange={(event) => setNewPart({ ...newPart, price: event.target.value })} required />
        <input aria-label="Stock quantity" type="number" min="0" step="1" placeholder="Stock" value={newPart.quantity} onChange={(event) => setNewPart({ ...newPart, quantity: event.target.value })} required />
        <button className="btn btn-primary small">Add part</button>
      </form>
      {data?.length ? <Table headings={['Part details', 'Image URL', 'Price', 'Stock', 'Update', 'Remove']}>
        {data.map((part) => {
          const edit = partEdits[part._id] || { partName: part.partName, description: part.description, imageUrl: part.imageUrl || '', price: part.price, quantity: part.quantity };
          return <tr key={part._id}>
            <td><input aria-label={`Name for ${part.partName}`} value={edit.partName} onChange={(event) => setPartEdits({ ...partEdits, [part._id]: { ...edit, partName: event.target.value } })} /><input aria-label={`Description for ${part.partName}`} value={edit.description} onChange={(event) => setPartEdits({ ...partEdits, [part._id]: { ...edit, description: event.target.value } })} /></td>
            <td><input aria-label={`Image URL for ${part.partName}`} type="url" value={edit.imageUrl} onChange={(event) => setPartEdits({ ...partEdits, [part._id]: { ...edit, imageUrl: event.target.value } })} /></td>
            <td><input aria-label={`Price for ${part.partName}`} type="number" min="0" value={edit.price} onChange={(event) => setPartEdits({ ...partEdits, [part._id]: { ...edit, price: event.target.value } })} /></td>
            <td><input aria-label={`Stock for ${part.partName}`} type="number" min="0" step="1" value={edit.quantity} onChange={(event) => setPartEdits({ ...partEdits, [part._id]: { ...edit, quantity: event.target.value } })} /></td>
            <td><button className="btn btn-primary small" type="button" onClick={() => runAction(() => api.updateSparePart(part._id, { ...edit, price: Number(edit.price), quantity: Number(edit.quantity) }), 'Spare part updated.')}>Save</button></td>
            <td><button className="btn btn-secondary small" type="button" onClick={() => runAction(() => api.deleteSparePart(part._id), 'Spare part deleted.')}>Delete</button></td>
          </tr>;
        })}
      </Table> : <p className="admin-empty">No parts available.</p>}
    </>
  );

  const renderContent = () => {
    if (section === 'Overview') return renderOverview();
    if (section === 'Customers') return renderCustomers();
    if (section === 'Mechanics') return renderWorkers('mechanic');
    if (section === 'Delivery boys') return renderWorkers('deliveryBoy');
    if (section === 'Repair requests') return renderRepairs();
    if (section === 'Spare parts') return renderParts();
    if (section === 'Orders') return renderOrders();
    if (section === 'Live tracking') return data?.length ? <div className="admin-location-list">{data.map((worker) => {
      const url = `https://www.openstreetmap.org/?mlat=${worker.latitude}&mlon=${worker.longitude}#map=16/${worker.latitude}/${worker.longitude}`;
      return <article className="activity-card" key={`${worker.role}-${worker.id}`}><strong>{worker.name} · {worker.role}</strong><p>Last update: {new Date(worker.updatedAt).toLocaleTimeString()}</p><a className="text-link" href={url} target="_blank" rel="noreferrer"><MapPinned size={14} /> Open map</a></article>;
    })}</div> : <p className="admin-empty">No workers are currently sharing a recent location.</p>;
    if (section === 'Ratings') return data?.length ? <Table headings={['Customer', 'Worker type', 'Rating', 'Review', 'Date']}>{data.map((rating) => <tr key={rating._id}><td>{rating.customer?.name || rating.customer?.email}</td><td>{rating.workerType}</td><td>{rating.rating}/5</td><td>{rating.review || '—'}</td><td>{new Date(rating.createdAt).toLocaleDateString()}</td></tr>)}</Table> : <p className="admin-empty">No ratings yet.</p>;
    if (section === 'Payments') return data?.length ? <Table headings={['Customer', 'For', 'Amount', 'Method', 'Status', 'Reference', 'Action']}>{data.map((payment) => <tr key={payment._id}><td>{payment.customer?.email}</td><td>{payment.repairRequest ? `${payment.repairRequest.vehicle} repair` : `${payment.lineItems?.length || payment.orders?.length || 0} spare-parts item(s)`}</td><td>₹{payment.amount}</td><td>{payment.method}</td><td><StatusBadge status={payment.status} /></td><td>{payment.providerPaymentId || payment.providerOrderId || '—'}</td><td>{payment.method === 'COD' && payment.status === 'Pending' && <button className="btn btn-primary small" type="button" onClick={() => runAction(() => api.markAdminPaymentPaid(payment._id), 'Cash payment recorded.')}>Mark paid</button>}</td></tr>)}</Table> : <p className="admin-empty">No payment records yet.</p>;
    if (section === 'Complaints') return data?.length ? <Table headings={['Customer', 'Issue', 'Type', 'Details', 'Status', 'Update']}>{data.map((complaint) => {
      const edit = complaintEdits[complaint._id] || { status: complaint.status, adminNote: complaint.adminNote || '' };
      return <tr key={complaint._id}><td>{complaint.customerEmail}</td><td>{complaint.subject}</td><td>{complaint.aboutRole}</td><td>{complaint.description}</td><td><select value={edit.status} onChange={(event) => setComplaintEdits({ ...complaintEdits, [complaint._id]: { ...edit, status: event.target.value } })}><option>Open</option><option>In review</option><option>Resolved</option></select></td><td><button className="btn btn-primary small" type="button" onClick={() => runAction(() => api.updateComplaint(complaint._id, edit), 'Complaint updated.')}>Save</button></td></tr>;
    })}</Table> : <p className="admin-empty">No complaints received.</p>;
    if (section === 'Settings') return (
      <section className="customer-panel admin-settings">
        <h3>Admin profile</h3>
        <form className="auth-form" onSubmit={(event) => {
          event.preventDefault();
          runAction(async () => {
            const result = await api.updateAdminProfile(profileForm);
            onLogin({ ...result.admin, role: 'admin' }, result.token);
          }, 'Profile updated.');
        }}>
          <label><span>Name</span><input value={profileForm.name} onChange={(event) => setProfileForm({ ...profileForm, name: event.target.value })} required /></label>
          <label><span>Email</span><input type="email" value={profileForm.email} onChange={(event) => setProfileForm({ ...profileForm, email: event.target.value })} required /></label>
          <button className="btn btn-primary small">Save profile</button>
        </form>
        <h3>Change password</h3>
        <form className="auth-form" onSubmit={(event) => {
          event.preventDefault();
          runAction(async () => {
            await api.changePassword(passwordForm);
            setPasswordForm({ currentPassword: '', newPassword: '' });
          }, 'Password changed.');
        }}>
          <label><span>Current password</span><input type="password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} required /></label>
          <label><span>New password</span><input type="password" minLength={8} value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} required /></label>
          <button className="btn btn-secondary small">Change password</button>
        </form>
      </section>
    );
    return <p className="admin-empty">No data available.</p>;
  };

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link className="admin-brand" to="/admin/dashboard"><span className="brand-icon"><Wrench size={17} /></span><span>DynaMech <small>ADMIN</small></span></Link>
        <div className="admin-nav-label">PLATFORM</div>
        <nav className="admin-navigation">
          {navigation.map(({ label, icon: Icon }) => (
            <button type="button" className={section === label ? 'admin-nav-item active' : 'admin-nav-item'} key={label} onClick={() => selectSection(label)}>
              <Icon size={17} /> {label}
            </button>
          ))}
        </nav>
        <button type="button" className="admin-logout" onClick={onLogout}><LogOut size={17} /> Sign out</button>
      </aside>
      <div className="admin-content">
        <header className="admin-topbar">
          <div><div className="eyebrow">DynaMech control centre</div><h1>{section}</h1></div>
          <div className="admin-profile"><span className="admin-avatar">{user.name?.charAt(0)?.toUpperCase() || 'A'}</span><span><strong>{user.name}</strong><small>Administrator</small></span></div>
        </header>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        {isLoading ? <p className="admin-loading">Loading {section.toLowerCase()}...</p> : <section className="admin-panel">{renderContent()}</section>}
      </div>
    </div>
  );
}
