import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useCart } from '../context/CartContext';
import { StatusBadge } from '../components/Common';

export function CheckoutPage() {
  const { items, totalAmount, clearCart } = useCart();
  const navigate = useNavigate();
  const [presets, setPresets] = useState([]);
  const [distanceNote, setDistanceNote] = useState('');
  const [locationMode, setLocationMode] = useState('PRESET');
  const [localityPreset, setLocalityPreset] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest('/warehouses/presets')
      .then((res) => {
        setPresets(res.data.presets || []);
        setDistanceNote(res.data.distanceNote || '');
        if (res.data.presets?.length > 0) {
          setLocalityPreset(res.data.presets[0].id);
        }
      })
      .catch((err) => setError(err.message));
  }, []);

  const handleCheckout = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        deliveryAddress,
        paymentMethod: 'COD',
        items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      };
      if (locationMode === 'PRESET') {
        payload.localityPreset = localityPreset;
      } else {
        payload.latitude = Number(latitude);
        payload.longitude = Number(longitude);
      }

      const res = await apiRequest('/orders/checkout', { method: 'POST', body: payload });
      clearCart();
      navigate(`/orders/${res.data.order.orderId}/confirmation`, { state: { checkoutResult: res.data } });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="container">
        <div className="card">Cart is empty. <Link to="/">Browse products</Link></div>
      </div>
    );
  }

  return (
    <div className="container" style={{ maxWidth: 720 }}>
      <div className="card">
        <h2>Checkout (Cash on Delivery — Hubballi)</h2>
        {distanceNote && <div className="alert alert-info">{distanceNote}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        <form onSubmit={handleCheckout}>
          <label>Delivery Location Input Method</label>
          <select value={locationMode} onChange={(e) => setLocationMode(e.target.value)}>
            <option value="PRESET">Validated Hubballi Locality Preset</option>
            <option value="COORDINATES">Explicit Hubballi Latitude / Longitude</option>
          </select>

          {locationMode === 'PRESET' ? (
            <>
              <label>Hubballi Locality</label>
              <select value={localityPreset} onChange={(e) => setLocalityPreset(e.target.value)} required>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.latitude}, {p.longitude})
                  </option>
                ))}
              </select>
            </>
          ) : (
            <div className="grid-2">
              <div>
                <label>Hubballi Latitude (15.25 – 15.50)</label>
                <input type="number" step="0.0001" value={latitude} onChange={(e) => setLatitude(e.target.value)} required />
              </div>
              <div>
                <label>Hubballi Longitude (75.00 – 75.25)</label>
                <input type="number" step="0.0001" value={longitude} onChange={(e) => setLongitude(e.target.value)} required />
              </div>
            </div>
          )}

          <label htmlFor="checkout-delivery-address">Full Delivery Address (Hubballi)</label>
          <textarea
            id="checkout-delivery-address"
            rows="2"
            value={deliveryAddress}
            onChange={(e) => setDeliveryAddress(e.target.value)}
            required
            placeholder="House/Shop No, Street, Hubballi Locality, Karnataka"
          />

          <label>Payment Method</label>
          <input value="Cash on Delivery (COD)" disabled />

          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>Order Total: ₹{totalAmount.toFixed(2)}</strong>
            <button className="btn" type="submit" disabled={submitting}>
              {submitting ? 'Allocating & Reserving...' : 'Place COD Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function OrderConfirmationPage() {
  const { id } = useParams();
  const location = useLocation();
  const checkoutResult = location.state?.checkoutResult;

  return (
    <div className="container" style={{ maxWidth: 820 }}>
      <div className="card">
        <h2>Order Confirmation #{id}</h2>
        {checkoutResult ? (
          <>
            <div className={`alert ${checkoutResult.mode === 'ALLOCATED' ? 'alert-success' : 'alert-info'}`}>
              {checkoutResult.mode === 'ALLOCATED'
                ? `Confirmed & Reserved at Sub-Warehouse #${checkoutResult.order.warehouseId}`
                : `Pending Replenishment from Main Warehouse to Sub-Warehouse #${checkoutResult.order.warehouseId} (2-hour window)`}
            </div>
            <h3>Engine Outcomes</h3>
            <p className="muted">{checkoutResult.outcomes?.E1?.customerLocation?.distanceNote}</p>
            <ul>
              <li>
                <strong>E1 Selected Warehouse:</strong>{' '}
                {checkoutResult.outcomes?.E1?.selectedWarehouse
                  ? `${checkoutResult.outcomes.E1.selectedWarehouse.name} (~${checkoutResult.outcomes.E1.selectedWarehouse.distanceKm} km)`
                  : `Replenishment target: ${checkoutResult.outcomes?.E1?.replenishmentTargetWarehouse?.name}`}
              </li>
              <li>
                <strong>E2 Transaction:</strong> {checkoutResult.outcomes?.E2?.transactionStatus} (
                {checkoutResult.outcomes?.E2?.durationMs} ms)
              </li>
              <li>
                <strong>E3 Concurrency:</strong>{' '}
                {checkoutResult.mode === 'ALLOCATED'
                  ? `Attempts=${checkoutResult.outcomes?.E3?.attempts}, Retries=${checkoutResult.outcomes?.E3?.retries}`
                  : 'Non-blocking replenishment (0 inventory locks held while waiting)'}
              </li>
            </ul>
          </>
        ) : (
          <p>Order #{id} recorded.</p>
        )}
        <div className="row">
          <Link className="btn" to={`/orders/${id}`}>Track Order #{id}</Link>
          <Link className="btn btn-secondary" to="/orders">View Order History</Link>
        </div>
      </div>
    </div>
  );
}

export function CustomerOrdersPage() {
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/orders')
      .then((res) => setOrders(res.data || []))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>My Order History</h2>
        {error && <div className="alert alert-error">{error}</div>}
        <table>
          <thead>
            <tr>
              <th>Order #</th>
              <th>Date</th>
              <th>Warehouse</th>
              <th>Status</th>
              <th>Payment</th>
              <th>Total</th>
              <th>Track</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.order_id}>
                <td>#{o.order_id}</td>
                <td>{new Date(o.order_date).toLocaleString()}</td>
                <td>{o.warehouse_name || 'Pending'}</td>
                <td><StatusBadge status={o.status} /></td>
                <td>{o.payment_method} / <StatusBadge status={o.payment_status} /></td>
                <td>₹{Number(o.order_total).toFixed(2)}</td>
                <td><Link className="btn btn-sm btn-secondary" to={`/orders/${o.order_id}`}>Track / Return</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OrderTrackingPage() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [returnMsg, setReturnMsg] = useState('');
  const [returnQty, setReturnQty] = useState({});

  const loadOrder = () => {
    apiRequest(`/orders/${id}`)
      .then((res) => setOrder(res.data))
      .catch((err) => setError(err.message));
  };

  useEffect(loadOrder, [id]);

  const submitReturn = async (orderItemId) => {
    setError('');
    setReturnMsg('');
    try {
      const qty = Number(returnQty[orderItemId] || 1);
      const res = await apiRequest('/returns', { method: 'POST', body: { orderItemId, quantity: qty } });
      setReturnMsg(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  if (error && !order) return <div className="container"><div className="alert alert-error">{error}</div></div>;
  if (!order) return <div className="container"><div className="card">Loading order...</div></div>;

  return (
    <div className="container">
      <div className="card">
        <h2>Order Tracking #{order.order_id}</h2>
        {error && <div className="alert alert-error">{error}</div>}
        {returnMsg && <div className="alert alert-success">{returnMsg}</div>}
        <p>
          <strong>Status:</strong> <StatusBadge status={order.status} /> |{' '}
          <strong>Warehouse:</strong> {order.warehouse_name} |{' '}
          <strong>Payment:</strong> {order.payment_method} ({order.payment_status})
        </p>
        <p><strong>Delivery Address:</strong> {order.delivery_address}</p>
        {order.delivered_at && (
          <p className="muted">Delivered at (audit timestamp): {new Date(order.delivered_at).toLocaleString()}</p>
        )}

        <h3>Items</h3>
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Qty</th>
              <th>Unit Price</th>
              <th>Line Total</th>
              {order.status === 'DELIVERED' && <th>7-Day Return Request</th>}
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.order_item_id}>
                <td>{item.product_name}</td>
                <td>{item.quantity}</td>
                <td>₹{Number(item.unit_price).toFixed(2)}</td>
                <td>₹{Number(item.line_total).toFixed(2)}</td>
                {order.status === 'DELIVERED' && (
                  <td>
                    <div className="row">
                      <input
                        type="number"
                        min="1"
                        max={item.quantity}
                        value={returnQty[item.order_item_id] ?? 1}
                        onChange={(e) => setReturnQty({ ...returnQty, [item.order_item_id]: e.target.value })}
                        style={{ width: 70, margin: 0 }}
                      />
                      <button className="btn btn-sm" onClick={() => submitReturn(item.order_item_id)}>
                        Request Return
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CustomerReturnsPage() {
  const [returns, setReturns] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/returns')
      .then((res) => setReturns(res.data || []))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div className="container">
      <div className="card">
        <h2>My Return Requests</h2>
        {error && <div className="alert alert-error">{error}</div>}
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
            </tr>
          </thead>
          <tbody>
            {returns.map((r) => (
              <tr key={r.return_id}>
                <td>#{r.return_id}</td>
                <td>#{r.order_id}</td>
                <td>{r.product_name}</td>
                <td>{r.quantity}</td>
                <td><StatusBadge status={r.condition_status} /></td>
                <td>{r.disposition}</td>
                <td><StatusBadge status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
