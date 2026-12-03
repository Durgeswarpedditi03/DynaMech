import { useEffect, useState } from 'react';
import { ChevronDown, Menu, X, ShieldCheck, Wrench, ShoppingCart, UserRound } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useCart } from '../context/CartContext.jsx';

const navItems = [
  { label: 'Home', to: '/' },
  { label: 'Services', to: '/services' },
  { label: 'Mechanics', to: '/mechanics' },
  { label: 'Spare parts', to: '/spare-parts' },
  { label: 'About', to: '/about' }
];

export default function Navbar({ user, onLogout }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { itemCount } = useCart();

  const closeMenu = (event) => {
    setMenuOpen(false);
    const dropdown = event.currentTarget.closest('details');
    if (dropdown) dropdown.open = false;
  };

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    handleScroll();
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <header className={`site-header ${scrolled ? 'scrolled' : ''}`}>
      <nav className="navbar container">
        <NavLink to="/" className="brand-mark" aria-label="DynaMech home">
          <span className="brand-icon"><Wrench size={16} /></span>
          <span>DynaMech</span>
        </NavLink>

        <div className={`nav-links ${menuOpen ? 'open' : ''}`}>
          {navItems.map((item) => (
            <NavLink key={item.label} to={item.to} className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'} onClick={() => setMenuOpen(false)}>
              {item.label}
            </NavLink>
          ))}
          {user ? (
            <div className="nav-account-actions">
              {user.role === 'admin' ? (
                <NavLink to="/admin/dashboard" className="nav-item" onClick={closeMenu}>Admin dashboard</NavLink>
              ) : ['mechanic', 'deliveryBoy'].includes(user.role) ? (
                <NavLink to="/worker/dashboard" className="nav-item" onClick={closeMenu}>Worker dashboard</NavLink>
              ) : (
                <>
                  <NavLink to="/dashboard" className="nav-item" onClick={closeMenu}>Dashboard</NavLink>
                  <NavLink to="/cart" className="nav-item cart-link" onClick={closeMenu}>
                    <ShoppingCart size={17} /> Cart {itemCount > 0 && <span className="cart-count">{itemCount}</span>}
                  </NavLink>
                </>
              )}
              <button type="button" className="btn btn-ghost nav-logout" onClick={() => { setMenuOpen(false); onLogout(); }}>Logout</button>
            </div>
          ) : (
            <div className="nav-account-actions">
              <details className="nav-auth-dropdown">
                <summary className="btn btn-ghost"><UserRound size={15} /> Sign in <ChevronDown size={15} /></summary>
                <div className="nav-auth-panel">
                  <span className="nav-auth-heading">Choose your account</span>
                  <NavLink to="/login" onClick={closeMenu}>Customer <small>Book help and manage orders</small></NavLink>
                  <NavLink to="/worker/login" onClick={closeMenu}>Driver / mechanic <small>Open your work dashboard</small></NavLink>
                </div>
              </details>
              <details className="nav-auth-dropdown">
                <summary className="btn btn-primary">Sign up <ChevronDown size={15} /></summary>
                <div className="nav-auth-panel">
                  <span className="nav-auth-heading">Create an account</span>
                  <NavLink to="/register" onClick={closeMenu}>Customer <small>Get roadside support</small></NavLink>
                  <NavLink to="/worker/register" onClick={closeMenu}>Driver / mechanic <small>Apply to join the network</small></NavLink>
                </div>
              </details>
            </div>
          )}
        </div>

        <button type="button" className="menu-toggle" aria-label="Toggle navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </nav>
      <div className="nav-secure"><ShieldCheck size={14} /> A smoother way to get back on the road</div>
    </header>
  );
}
