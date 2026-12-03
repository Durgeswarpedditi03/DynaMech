import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useState } from 'react';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import ServiceRequest from './pages/ServiceRequest';
import Mechanics from './pages/Mechanics';
import SpareParts from './pages/SpareParts';
import Cart from './pages/Cart';
import AdminLogin from './pages/AdminLogin';
import AdminDashboard from './pages/AdminDashboard';
import WorkerAuth from './pages/WorkerAuth';
import WorkerDashboard from './pages/WorkerDashboard';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import ProtectedRoute from './components/ProtectedRoute';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from './services/api';

function getSavedUser() {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const savedUser = localStorage.getItem(AUTH_USER_KEY);
  if (!token || !savedUser) {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    return null;
  }

  try {
    return JSON.parse(savedUser);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    return null;
  }
}

function App() {
  const [authUser, setAuthUser] = useState(getSavedUser);
  const location = useLocation();
  const isAdminArea = location.pathname.startsWith('/admin');

  const handleLogin = (user, token) => {
    const authenticatedUser = { ...user, role: user.role || 'customer' };
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authenticatedUser));
    setAuthUser(authenticatedUser);
  };
  const handleLogout = () => {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    setAuthUser(null);
  };

  return (
    <div className="app-shell">
      {!isAdminArea && <Navbar user={authUser} onLogout={handleLogout} />}
      <main className="app-main">
        <Routes>
          <Route path="/admin/login" element={<AdminLogin onLogin={handleLogin} />} />
          <Route path="/admin/dashboard" element={<ProtectedRoute authUser={authUser} requiredRole="admin"><AdminDashboard user={authUser} onLogout={handleLogout} onLogin={handleLogin} /></ProtectedRoute>} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/worker/login" element={<WorkerAuth onLogin={handleLogin} />} />
          <Route path="/worker/register" element={<WorkerAuth mode="register" onLogin={handleLogin} />} />
          <Route path="/worker/dashboard" element={<ProtectedRoute authUser={authUser} allowedRoles={['mechanic', 'deliveryBoy']}><WorkerDashboard user={authUser} /></ProtectedRoute>} />
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login onLogin={handleLogin} />} />
          <Route path="/register" element={<Register onLogin={handleLogin} />} />
          <Route path="/dashboard" element={<ProtectedRoute authUser={authUser} requiredRole="customer"><Dashboard user={authUser} onLogin={handleLogin} /></ProtectedRoute>} />
          <Route path="/service-request" element={<ProtectedRoute authUser={authUser} requiredRole="customer"><ServiceRequest /></ProtectedRoute>} />
          <Route path="/mechanics" element={<Mechanics />} />
          <Route path="/spare-parts" element={<SpareParts />} />
          <Route path="/cart" element={<ProtectedRoute authUser={authUser} requiredRole="customer"><Cart /></ProtectedRoute>} />
          <Route path="/about" element={<section className="section-shell"><div className="section-heading"><div className="eyebrow">About</div><h2>Built for modern mobility care</h2></div><p className="muted-copy">DynaMech connects customers with trusted mechanics and dependable spare-parts support for everyday vehicle issues.</p></section>} />
          <Route path="/how-it-works" element={<section className="section-shell"><div className="section-heading"><div className="eyebrow">Process</div><h2>How it works</h2></div><p className="muted-copy">Report the problem, share the location, match with a mechanic, and get your vehicle repaired with confidence.</p></section>} />
          <Route path="/services" element={<section className="section-shell"><div className="section-heading"><div className="eyebrow">Services</div><h2>Reliable help for every road situation</h2></div><p className="muted-copy">From battery issues to breakdown assistance and spare-part support, DynaMech is designed for daily reliability.</p></section>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      {!isAdminArea && <Footer />}
    </div>
  );
}

export default App;
