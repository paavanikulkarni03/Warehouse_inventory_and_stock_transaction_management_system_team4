import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { StatusBadge } from '../components/Common';

export function AdminDashboardPage() {
  const [summary, setSummary] = useState(null);
  const [engines, setEngines] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([apiRequest('/reports/summary'), apiRequest('/reports/engines')])
      .then(([s, e]) => {
        setSummary(s.data);
        setEngines(e.data);
      })
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>Admin System Overview (Hubballi Network)</h2>
        {error && <div className="alert alert-error">{error}</div>}
        {summary && (
          <div className="grid">
            <div className="card"><strong>Total Stock</strong><h3>{summary.inventoryTotals?.total_stock}</h3></div>
            <div className="card"><strong>Reserved Stock</strong><h3>{summary.inventoryTotals?.reserved_stock}</h3></div>
            <div className="card"><strong>Quarantined Stock</strong><h3>{summary.inventoryTotals?.quarantined_stock}</h3></div>
            <div className="card"><strong>Available Stock</strong><h3>{summary.inventoryTotals?.available_stock}</h3></div>
          </div>
        )}
        {engines && (
          <div className="card">
            <h3>Live Engine Metrics (E1–E4)</h3>
            <pre style={{ overflowX: 'auto', fontSize: '0.82rem' }}>{JSON.stringify(engines, null, 2)}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminProductsPage() {
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ name: '', category: '', price: '', reorder_threshold: 5 });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    apiRequest('/products?includeInactive=true')
      .then((res) => setProducts(res.data || []))
      .catch((err) => setError(err.message));
  };
  useEffect(load, []);

  const create = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/products', { method: 'POST', body: form });
      setMsg('Product created across all warehouses.');
      setForm({ name: '', category: '', price: '', reorder_threshold: 5 });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="container">
      {error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}
      <div className="card">
        <h2>Product Management (6-Column Schema)</h2>
        <form className="grid" onSubmit={create}>
          <div><label>Name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div><label>Category</label><input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required /></div>
          <div><label>Price (INR)</label><input type="number" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></div>
          <div><label>Reorder Threshold</label><input type="number" value={form.reorder_threshold} onChange={(e) => setForm({ ...form, reorder_threshold: e.target.value })} required /></div>
          <div style={{ alignSelf: 'end', marginBottom: '0.75rem' }}><button className="btn" type="submit">Add Product</button></div>
        </form>
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Category</th><th>Price</th><th>Threshold</th><th>Status</th></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.product_id}>
                <td>{p.product_id}</td><td>{p.name}</td><td>{p.category}</td><td>₹{p.price}</td><td>{p.reorder_threshold}</td><td><StatusBadge status={p.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminWarehousesPage() {
  const [warehouses, setWarehouses] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/warehouses')
      .then((res) => setWarehouses(res.data || []))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>Hubballi Warehouse Management</h2>
        {error && <div className="alert alert-error">{error}</div>}
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Type</th><th>Coords</th><th>Address</th><th>Status</th></tr></thead>
          <tbody>
            {warehouses.map((w) => (
              <tr key={w.warehouse_id}>
                <td>{w.warehouse_id}</td><td>{w.name}</td><td>{w.type}</td>
                <td>{w.latitude}, {w.longitude}</td><td>{w.address}</td><td><StatusBadge status={w.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminInventoryPage() {
  const [inventory, setInventory] = useState([]);
  const [form, setForm] = useState({ warehouseId: 1, productId: 1, totalDelta: 10, reason: 'Restock' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    apiRequest('/inventory')
      .then((res) => setInventory(res.data || []))
      .catch((err) => setError(err.message));
  };
  useEffect(load, []);

  const adjust = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/inventory/adjust', { method: 'PATCH', body: form });
      setMsg('Inventory updated.');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="container">
      {error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}
      <div className="card">
        <h2>Admin Inventory Management</h2>
        <form className="grid" onSubmit={adjust}>
          <div><label>Warehouse ID</label><input type="number" value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: Number(e.target.value) })} /></div>
          <div><label>Product ID</label><input type="number" value={form.productId} onChange={(e) => setForm({ ...form, productId: Number(e.target.value) })} /></div>
          <div><label>Total Stock Delta (+/-)</label><input type="number" value={form.totalDelta} onChange={(e) => setForm({ ...form, totalDelta: Number(e.target.value) })} /></div>
          <div><label>Reason</label><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
          <div style={{ alignSelf: 'end', marginBottom: '0.75rem' }}><button className="btn" type="submit">Apply Adjustment</button></div>
        </form>
        <table>
          <thead><tr><th>Warehouse</th><th>Product</th><th>Total</th><th>Reserved</th><th>Quarantined</th><th>Available</th><th>Threshold</th></tr></thead>
          <tbody>
            {inventory.map((i) => (
              <tr key={i.inventory_id}>
                <td>{i.warehouse_name}</td><td>{i.product_name}</td><td>{i.total_stock}</td><td>{i.reserved_stock}</td><td>{i.quarantined_stock}</td><td><strong>{i.available_stock}</strong></td><td>{i.reorder_threshold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', password: '', roleId: 2, warehouseId: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    Promise.all([apiRequest('/users'), apiRequest('/roles'), apiRequest('/warehouses')])
      .then(([u, r, w]) => {
        setUsers(u.data || []);
        setRoles(r.data || []);
        setWarehouses(w.data || []);
      })
      .catch((err) => setError(err.message));
  };
  useEffect(load, []);

  const create = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/users', { method: 'POST', body: form });
      setMsg('User created.');
      setForm({ name: '', email: '', password: '', roleId: 2, warehouseId: '' });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="container">
      {error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-success">{msg}</div>}
      <div className="card">
        <h2>User &amp; Role Management</h2>
        <form className="grid" onSubmit={create}>
          <div><label>Name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div><label>Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
          <div><label>Password</label><input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
          <div>
            <label>Role</label>
            <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: Number(e.target.value) })}>
              {roles.map((r) => <option key={r.role_id} value={r.role_id}>{r.role_name}</option>)}
            </select>
          </div>
          <div>
            <label>Assigned Warehouse (Staff)</label>
            <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
              <option value="">None (Customer/Admin)</option>
              {warehouses.map((w) => <option key={w.warehouse_id} value={w.warehouse_id}>{w.name}</option>)}
            </select>
          </div>
          <div style={{ alignSelf: 'end', marginBottom: '0.75rem' }}><button className="btn" type="submit">Create Account</button></div>
        </form>
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Role</th><th>Warehouse</th><th>Status</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.user_id}>
                <td>{u.user_id}</td><td>{u.name}</td><td>{u.email}</td><td>{u.role_name}</td><td>{u.warehouse_name || '-'}</td><td><StatusBadge status={u.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminAuditsPage() {
  const [audits, setAudits] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/audits')
      .then((res) => setAudits(res.data || []))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>Audit Records</h2>
        {error && <div className="alert alert-error">{error}</div>}
        <table>
          <thead><tr><th>Audit #</th><th>Actor</th><th>Action</th><th>Entity</th><th>Entity ID</th><th>Details</th><th>Timestamp</th></tr></thead>
          <tbody>
            {audits.map((a) => (
              <tr key={a.audit_id}>
                <td>#{a.audit_id}</td>
                <td>{a.actor_name || 'SYSTEM'}</td>
                <td><span className="badge badge-info">{a.action_type}</span></td>
                <td>{a.entity_type}</td>
                <td>{a.entity_id}</td>
                <td style={{ maxWidth: 320, wordBreak: 'break-word' }}>{a.details}</td>
                <td>{new Date(a.timestamp).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminReportsPage() {
  const [summary, setSummary] = useState(null);
  const [engines, setEngines] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([apiRequest('/reports/summary'), apiRequest('/reports/engines')])
      .then(([s, e]) => {
        setSummary(s.data);
        setEngines(e.data);
      })
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>System Reports &amp; Engine KPIs</h2>
        {error && <div className="alert alert-error">{error}</div>}
        {summary && (
          <>
            <h3>Orders by Status</h3>
            <table>
              <thead><tr><th>Status</th><th>Count</th></tr></thead>
              <tbody>
                {summary.ordersByStatus.map((row) => (
                  <tr key={row.status}><td><StatusBadge status={row.status} /></td><td>{row.count}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {engines && (
          <>
            <h3>Live Engine Metrics Snapshot</h3>
            <pre style={{ overflowX: 'auto', fontSize: '0.82rem' }}>{JSON.stringify(engines, null, 2)}</pre>
          </>
        )}
      </div>
    </div>
  );
}
