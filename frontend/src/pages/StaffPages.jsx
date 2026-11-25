import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from '../components/Common';

export function StaffDashboardPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiRequest('/orders'),
      user.role === 'WAREHOUSE_MANAGER' ? apiRequest('/reports/summary') : Promise.resolve(null),
    ])
      .then(([ordersRes, summaryRes]) => {
        setOrders(ordersRes.data || []);
        if (summaryRes) setSummary(summaryRes.data);
      })
      .catch((err) => setError(err.message));
  }, [user.role]);

  return (
    <div className="container">
      <div className="card">
        <h2>Warehouse Staff Dashboard</h2>
        <p className="muted">
          Signed in as <strong>{user.name}</strong> ({user.role}) — Assigned Warehouse ID: {user.warehouseId || 'All'}
        </p>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="grid">
          <div className="card">
            <strong>Assigned Orders</strong>
            <h3>{orders.length}</h3>
          </div>
          {summary && (
            <>
              <div className="card">
                <strong>Available Stock</strong>
                <h3>{summary.inventoryTotals?.available_stock ?? 0}</h3>
              </div>
              <div className="card">
                <strong>Quarantined Stock</strong>
                <h3>{summary.inventoryTotals?.quarantined_stock ?? 0}</h3>
              </div>
              <div className="card">
                <strong>Pending Replenishments</strong>
                <h3>{summary.pendingReplenishments}</h3>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function StaffOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    apiRequest('/orders')
      .then((res) => setOrders(res.data || []))
      .catch((err) => setError(err.message));
  };

  useEffect(load, []);

  const updateStatus = async (orderId, status) => {
    setError('');
    setMsg('');
    try {
      const res = await apiRequest(`/orders/${orderId}/status`, { method: 'PATCH', body: { status } });
      setMsg(res.message);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="container">
      <div className="card">
        <h2>Assigned Warehouse Orders</h2>
        {error && <div className="alert alert-error">{error}</div>}
        {msg && <div className="alert alert-success">{msg}</div>}
        <table>
          <thead>
            <tr>
              <th>Order #</th>
              <th>Customer</th>
              <th>Warehouse</th>
              <th>Status</th>
              <th>Payment</th>
              <th>Total</th>
              <th>Update Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.order_id}>
                <td>#{o.order_id}</td>
                <td>{o.customer_name}</td>
                <td>{o.warehouse_name}</td>
                <td><StatusBadge status={o.status} /></td>
                <td><StatusBadge status={o.payment_status} /></td>
                <td>₹{Number(o.order_total).toFixed(2)}</td>
                <td>
                  <div className="row">
                    {o.status === 'CONFIRMED' && (
                      <button className="btn btn-sm" onClick={() => updateStatus(o.order_id, 'PROCESSING')}>Process</button>
                    )}
                    {o.status === 'PROCESSING' && (
                      <button className="btn btn-sm" onClick={() => updateStatus(o.order_id, 'SHIPPED')}>Ship</button>
                    )}
                    {['CONFIRMED', 'PROCESSING', 'SHIPPED'].includes(o.status) && (
                      <button className="btn btn-sm btn-secondary" onClick={() => updateStatus(o.order_id, 'DELIVERED')}>
                        Mark Delivered
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StaffInventoryPage() {
  const [inventory, setInventory] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/inventory')
      .then((res) => setInventory(res.data || []))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>Warehouse Inventory View</h2>
        {error && <div className="alert alert-error">{error}</div>}
        <table>
          <thead>
            <tr>
              <th>Warehouse</th>
              <th>Product</th>
              <th>Total</th>
              <th>Reserved</th>
              <th>Quarantined</th>
              <th>Available (Derived)</th>
              <th>Reorder Threshold</th>
            </tr>
          </thead>
          <tbody>
            {inventory.map((row) => (
              <tr key={row.inventory_id}>
                <td>{row.warehouse_name}</td>
                <td>{row.product_name}</td>
                <td>{row.total_stock}</td>
                <td>{row.reserved_stock}</td>
                <td>{row.quarantined_stock}</td>
                <td><strong>{row.available_stock}</strong></td>
                <td>{row.reorder_threshold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StaffOperationsPage() {
  const { user } = useAuth();
  const [replenishments, setReplenishments] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({ sourceWarehouseId: 1, targetWarehouseId: 2, productId: 1, quantity: 5 });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    Promise.all([
      apiRequest('/replenishments'),
      apiRequest('/transfers'),
      apiRequest('/warehouses'),
      apiRequest('/products'),
    ])
      .then(([r, t, w, p]) => {
        setReplenishments(r.data || []);
        setTransfers(t.data || []);
        setWarehouses(w.data || []);
        setProducts(p.data || []);
      })
      .catch((err) => setError(err.message));
  };

  useEffect(load, []);

  const fulfill = async (requestId) => {
    setError('');
    setMsg('');
    try {
      const res = await apiRequest(`/replenishments/${requestId}/fulfill`, { method: 'POST' });
      setMsg(res.message);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const submitTransfer = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const res = await apiRequest('/transfers', { method: 'POST', body: form });
      setMsg(res.message);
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
        <h2>Replenishment Requests (2-Hour Window)</h2>
        <table>
          <thead>
            <tr>
              <th>Req #</th>
              <th>Order #</th>
              <th>Product</th>
              <th>From → To</th>
              <th>Qty</th>
              <th>Deadline</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {replenishments.map((r) => (
              <tr key={r.request_id}>
                <td>#{r.request_id}</td>
                <td>#{r.order_id}</td>
                <td>{r.product_name}</td>
                <td>{r.source_warehouse_name} → {r.requesting_warehouse_name}</td>
                <td>{r.quantity}</td>
                <td>{new Date(r.deadline_at).toLocaleString()}</td>
                <td><StatusBadge status={r.status} /></td>
                <td>
                  {r.status === 'PENDING' && (user.role === 'ADMIN' || user.warehouseId === 1) && (
                    <button className="btn btn-sm" onClick={() => fulfill(r.request_id)}>Fulfill Transfer</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(user.role === 'WAREHOUSE_MANAGER' || user.role === 'ADMIN') && (
        <div className="card">
          <h3>Create Stock Transfer</h3>
          <form className="grid" onSubmit={submitTransfer}>
            <div>
              <label>Source Warehouse</label>
              <select value={form.sourceWarehouseId} onChange={(e) => setForm({ ...form, sourceWarehouseId: Number(e.target.value) })}>
                {warehouses.map((w) => <option key={w.warehouse_id} value={w.warehouse_id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label>Target Warehouse</label>
              <select value={form.targetWarehouseId} onChange={(e) => setForm({ ...form, targetWarehouseId: Number(e.target.value) })}>
                {warehouses.map((w) => <option key={w.warehouse_id} value={w.warehouse_id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label>Product</label>
              <select value={form.productId} onChange={(e) => setForm({ ...form, productId: Number(e.target.value) })}>
                {products.map((p) => <option key={p.product_id} value={p.product_id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label>Quantity</label>
              <input type="number" min="1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />
            </div>
            <div style={{ alignSelf: 'end', marginBottom: '0.75rem' }}>
              <button className="btn" type="submit">Execute Transfer</button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <h3>Stock Transfer History</h3>
        <table>
          <thead>
            <tr>
              <th>Transfer #</th>
              <th>Source</th>
              <th>Target</th>
              <th>Product</th>
              <th>Qty</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {transfers.map((t) => (
              <tr key={t.transfer_id}>
                <td>#{t.transfer_id}</td>
                <td>{t.source_warehouse_name}</td>
                <td>{t.target_warehouse_name}</td>
                <td>{t.product_name}</td>
                <td>{t.quantity}</td>
                <td><StatusBadge status={t.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StaffReturnsPage() {
  const [returns, setReturns] = useState([]);
  const [recommendations, setRecommendations] = useState({});
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    apiRequest('/returns')
      .then((res) => setReturns(res.data || []))
      .catch((err) => setError(err.message));
  };

  useEffect(load, []);

  const loadRecommendations = async (returnId) => {
    try {
      const res = await apiRequest(`/returns/${returnId}/recommendations`);
      setRecommendations((prev) => ({ ...prev, [returnId]: res.data }));
    } catch (err) {
      setError(err.message);
    }
  };

  const inspect = async (returnId, conditionStatus, disposition, targetWarehouseId = null) => {
    setError('');
    setMsg('');
    try {
      const res = await apiRequest(`/returns/${returnId}/inspect`, {
        method: 'PATCH',
        body: { conditionStatus, disposition, targetWarehouseId },
      });
      setMsg(res.message);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="container">
      <div className="card">
        <h2>Return Inspection &amp; E1 Need Ranking</h2>
        {error && <div className="alert alert-error">{error}</div>}
        {msg && <div className="alert alert-success">{msg}</div>}
        <table>
          <thead>
            <tr>
              <th>Return #</th>
              <th>Order #</th>
              <th>Product</th>
              <th>Qty</th>
              <th>Condition</th>
              <th>Disposition</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {returns.map((r) => {
              const rec = recommendations[r.return_id];
              return (
                <tr key={r.return_id}>
                  <td>#{r.return_id}</td>
                  <td>#{r.order_id}</td>
                  <td>{r.product_name}</td>
                  <td>{r.quantity}</td>
                  <td><StatusBadge status={r.condition_status} /></td>
                  <td>{r.disposition}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>
                    {['REQUESTED', 'NEEDS_VERIFICATION'].includes(r.status) && (
                      <div className="row">
                        <button className="btn btn-sm btn-secondary" onClick={() => loadRecommendations(r.return_id)}>
                          E1 Rank Need
                        </button>
                        <button className="btn btn-sm" onClick={() => inspect(r.return_id, 'GOOD', 'RESTOCK')}>
                          Good → Restock
                        </button>
                        {rec?.recommendedWarehouse && (
                          <button
                            className="btn btn-sm"
                            onClick={() => inspect(r.return_id, 'GOOD', 'REDIRECT', rec.recommendedWarehouse.warehouseId)}
                          >
                            Redirect → {rec.recommendedWarehouse.warehouseName}
                          </button>
                        )}
                        <button className="btn btn-sm btn-danger" onClick={() => inspect(r.return_id, 'DAMAGED', 'QUARANTINE')}>
                          Damaged → Quarantine
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
