import { useEffect, useState } from 'react';
import { Activity, ClipboardList, LogOut, Package, Users, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';

const metrics = [
  { key: 'customers', label: 'Customers', icon: Users },
  { key: 'mechanics', label: 'Mechanics', icon: Wrench },
  { key: 'repairRequests', label: 'Repair requests', icon: ClipboardList },
  { key: 'sparePartsOrders', label: 'Spare parts orders', icon: Package },
  { key: 'pendingRequests', label: 'Pending requests', icon: Activity },
  { key: 'completedRequests', label: 'Completed requests', icon: ClipboardList }
];

function StatusBadge({ status }) {
  const statusClass = status?.toLowerCase().replace(/[^a-z]+/g, '-') || 'unknown';
  return <span className={`admin-status ${statusClass}`}>{status || 'Unknown'}</span>;
}

export default function AdminDashboard({ user, onLogout }) {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isCurrent = true;
    api.getAdminDashboard()
      .then((result) => {
        if (isCurrent) setDashboard(result);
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

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link className="admin-brand" to="/admin/dashboard">
          <span className="brand-icon"><Wrench size={17} /></span>
          <span>DynaMech <small>ADMIN</small></span>
        </Link>
        <div className="admin-nav-label">WORKSPACE</div>
        <div className="admin-nav-item active"><Activity size={18} /> Overview</div>
        <div className="admin-sidebar-note">Management sections will be added in the next phases.</div>
        <button type="button" className="admin-logout" onClick={onLogout}>
          <LogOut size={17} /> Sign out
        </button>
      </aside>

      <div className="admin-content">
        <header className="admin-topbar">
          <div>
            <div className="eyebrow">Platform overview</div>
            <h1>Admin dashboard</h1>
          </div>
          <div className="admin-profile">
            <span className="admin-avatar">{user.name?.charAt(0)?.toUpperCase() || 'A'}</span>
            <span><strong>{user.name}</strong><small>Administrator</small></span>
          </div>
        </header>

        {error && <p className="form-error" role="alert">{error}</p>}
        {isLoading ? <p className="admin-loading">Loading platform metrics...</p> : (
          <>
            <section className="admin-metrics" aria-label="Platform metrics">
              {metrics.map(({ key, label, icon: Icon }) => (
                <article className="admin-metric-card" key={key}>
                  <div className="admin-metric-icon"><Icon size={19} /></div>
                  <span>{label}</span>
                  <strong>{dashboard?.metrics?.[key] ?? '—'}</strong>
                </article>
              ))}
              <article className="admin-metric-card admin-metric-pending">
                <div className="admin-metric-icon"><Package size={19} /></div>
                <span>Delivery boys</span>
                <strong>Not onboarded</strong>
                <small>Registration is planned for a later phase.</small>
              </article>
            </section>

            <div className="admin-tables">
              <section className="admin-panel">
                <div className="admin-panel-heading">
                  <div><div className="eyebrow">Latest activity</div><h2>Repair requests</h2></div>
                </div>
                {dashboard?.recentRepairs?.length ? (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>Customer</th><th>Vehicle</th><th>Issue</th><th>Status</th></tr></thead>
                      <tbody>
                        {dashboard.recentRepairs.map((request) => (
                          <tr key={request._id}>
                            <td>{request.customerEmail}</td>
                            <td>{request.vehicle}</td>
                            <td>{request.problem}</td>
                            <td><StatusBadge status={request.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="admin-empty">No repair requests yet.</p>}
              </section>

              <section className="admin-panel">
                <div className="admin-panel-heading">
                  <div><div className="eyebrow">Latest activity</div><h2>Spare parts orders</h2></div>
                </div>
                {dashboard?.recentOrders?.length ? (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>Customer</th><th>Part</th><th>Qty</th><th>Total</th><th>Status</th></tr></thead>
                      <tbody>
                        {dashboard.recentOrders.map((order) => (
                          <tr key={order._id}>
                            <td>{order.customerEmail}</td>
                            <td>{order.partName}</td>
                            <td>{order.quantity}</td>
                            <td>₹{order.totalPrice}</td>
                            <td><StatusBadge status={order.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="admin-empty">No spare parts orders yet.</p>}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
