import React from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export function StatusBadge({ status }) {
  const s = String(status || '').toUpperCase();
  let cls = 'badge';
  if (['DELIVERED', 'ACTIVE', 'CONFIRMED', 'COMPLETED', 'FULFILLED', 'APPROVED', 'PAID'].includes(s)) {
    cls += ' badge-success';
  } else if (['PENDING', 'PENDING_REPLENISHMENT', 'PROCESSING', 'SHIPPED', 'REQUESTED', 'NEEDS_VERIFICATION'].includes(s)) {
    cls += ' badge-warn';
  } else if (['CANCELLED', 'EXPIRED', 'DAMAGED', 'QUARANTINE', 'REJECTED', 'INACTIVE'].includes(s)) {
    cls += ' badge-danger';
  } else {
    cls += ' badge-info';
  }
  return <span className={cls}>{status}</span>;
}

export function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="container">Loading session...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="container">
        <div className="alert alert-error">Access forbidden for role {user.role}.</div>
      </div>
    );
  }
  return children;
}

export function Navbar() {
  const { user, logout } = useAuth();
  const { totalCount } = useCart();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <nav className="navbar">
      <div className="row">
        <Link to="/" className="brand">Hubballi Warehouse IMS</Link>
        <div className="nav-links">
          <Link to="/">Catalogue</Link>
          {(!user || user.role === 'CUSTOMER') && <Link to="/cart">Cart ({totalCount})</Link>}
          {user?.role === 'CUSTOMER' && <Link to="/orders">My Orders</Link>}
          {user?.role === 'CUSTOMER' && <Link to="/returns">My Returns</Link>}
          {(user?.role === 'SALESPERSON' || user?.role === 'WAREHOUSE_MANAGER') && (
            <>
              <Link to="/staff/dashboard">Warehouse Dashboard</Link>
              <Link to="/staff/orders">Orders</Link>
              <Link to="/staff/inventory">Inventory</Link>
              <Link to="/staff/operations">Transfers &amp; Replenishment</Link>
              <Link to="/staff/returns">Returns</Link>
            </>
          )}
          {user?.role === 'ADMIN' && (
            <>
              <Link to="/admin/dashboard">Admin</Link>
              <Link to="/admin/products">Products</Link>
              <Link to="/admin/warehouses">Warehouses</Link>
              <Link to="/admin/inventory">Inventory</Link>
              <Link to="/admin/users">Users</Link>
              <Link to="/admin/audits">Audits</Link>
              <Link to="/admin/reports">Reports</Link>
            </>
          )}
        </div>
      </div>
      <div className="nav-links">
        {user ? (
          <>
            <span className="badge badge-info">{user.name} ({user.role})</span>
            <button className="btn btn-secondary btn-sm" onClick={handleLogout}>Logout</button>
          </>
        ) : (
          <>
            <Link to="/login">Login</Link>
            <Link to="/staff/login">Staff Login</Link>
            <Link to="/register">Register</Link>
          </>
        )}
      </div>
    </nav>
  );
}
