import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useCart } from '../context/CartContext';
import { StatusBadge } from '../components/Common';
import { CategoryIllustration } from '../components/CategoryIllustration';

export function CataloguePage() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [productId, setProductId] = useState('');
  const [category, setCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { addItem } = useCart();

  const fetchProducts = async (searchVal = search, categoryVal = category) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (searchVal) params.set('search', searchVal);
      if (categoryVal) params.set('category', categoryVal);
      const res = await apiRequest(`/products?${params.toString()}`);
      setProducts(res.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchProductById = async (id) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/products/${id}`);
      setProducts(res.data ? [res.data] : []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts('', '');
  }, []);

  const categories = [...new Set(products.map((p) => p.category))];

  return (
    <div className="container">
      <div className="card">
        <h2>Hubballi Oil Product Catalogue</h2>
        <p className="muted">
          Explore trusted oils and find the right product for your everyday needs.
        </p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (productId) {
              fetchProductById(productId);
            } else {
              fetchProducts(search, category);
            }
          }}
        >
          <div style={{ flex: '2 1 220px' }}>
            <input
              placeholder="Search by product name or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <input
              type="number"
              min="1"
              placeholder="Search by Product ID..."
              aria-label="Search by Product ID"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            />
          </div>
          <div style={{ flex: '1 1 180px' }}>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <button className="btn" type="submit" style={{ marginBottom: '0.75rem' }}>Search</button>
        </form>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <div className="card">Loading products...</div>
      ) : (
        <div className="grid">
          {products.map((product) => (
            <div className="card" key={product.product_id}>
              <CategoryIllustration category={product.category} />
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="badge badge-info">{product.category}</span>
                <StatusBadge status={product.status} />
              </div>
              <h3 style={{ margin: '0.5rem 0' }}>
                <Link to={`/products/${product.product_id}`}>{product.name}</Link>
              </h3>
              <p style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0.25rem 0' }}>
                ₹{Number(product.price).toFixed(2)}
              </p>
              <p className="muted">Reorder threshold buffer: {product.reorder_threshold} units</p>
              <div className="row">
                <button className="btn btn-sm" onClick={() => addItem(product, 1)}>Add to Cart</button>
                <Link className="btn btn-secondary btn-sm" to={`/products/${product.product_id}`}>Details</Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProductDetailPage() {
  const { id } = useParams();
  const [product, setProduct] = useState(null);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState('');
  const { addItem } = useCart();
  const navigate = useNavigate();

  useEffect(() => {
    apiRequest(`/products/${id}`)
      .then((res) => setProduct(res.data))
      .catch((err) => setError(err.message));
  }, [id]);

  if (error) return <div className="container"><div className="alert alert-error">{error}</div></div>;
  if (!product) return <div className="container"><div className="card">Loading product details...</div></div>;

  return (
    <div className="container" style={{ maxWidth: 680 }}>
      <div className="card">
        <span className="badge badge-info">{product.category}</span>
        <h2>{product.name}</h2>
        <p style={{ fontSize: '1.25rem', fontWeight: 700 }}>₹{Number(product.price).toFixed(2)}</p>
        <p className="muted">
          Status: <StatusBadge status={product.status} /> | Reorder Threshold: {product.reorder_threshold}
        </p>
        <p>
          Max immediately reservable at a single sub-warehouse:{' '}
          <strong>{product.maxSingleWarehouseAvailable} units</strong>
          {product.maxSingleWarehouseAvailable === 0 && ' (Replenishment from Main Warehouse will be requested on checkout)'}
        </p>
        <div className="row" style={{ maxWidth: 260 }}>
          <input
            type="number"
            min="1"
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value)))}
          />
          <button
            className="btn"
            onClick={() => {
              addItem(product, qty);
              navigate('/cart');
            }}
          >
            Add &amp; View Cart
          </button>
        </div>
      </div>
    </div>
  );
}

export function CartPage() {
  const { items, updateQuantity, removeItem, totalAmount } = useCart();
  const navigate = useNavigate();

  return (
    <div className="container">
      <div className="card">
        <h2>Shopping Cart</h2>
        {items.length === 0 ? (
          <p className="muted">Your cart is empty. <Link to="/">Browse products</Link></p>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Unit Price</th>
                  <th>Quantity</th>
                  <th>Line Total</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.productId}>
                    <td>{item.name}</td>
                    <td>₹{item.price.toFixed(2)}</td>
                    <td style={{ maxWidth: 100 }}>
                      <input
                        type="number"
                        min="1"
                        value={item.quantity}
                        onChange={(e) => updateQuantity(item.productId, e.target.value)}
                        style={{ margin: 0 }}
                      />
                    </td>
                    <td>₹{(item.price * item.quantity).toFixed(2)}</td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => removeItem(item.productId)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row" style={{ justifyContent: 'space-between', marginTop: '1rem' }}>
              <h3>Total (COD): ₹{totalAmount.toFixed(2)}</h3>
              <button className="btn" onClick={() => navigate('/checkout')}>Proceed to Checkout</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
