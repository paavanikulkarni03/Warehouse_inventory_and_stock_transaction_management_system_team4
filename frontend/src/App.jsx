import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { Navbar, ProtectedRoute } from './components/Common';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { CartPage, CataloguePage, ProductDetailPage } from './pages/CustomerCataloguePages';
import {
  CheckoutPage,
  CustomerOrdersPage,
  CustomerReturnsPage,
  OrderConfirmationPage,
  OrderTrackingPage,
} from './pages/CustomerOrderPages';
import {
  StaffDashboardPage,
  StaffInventoryPage,
  StaffOperationsPage,
  StaffOrdersPage,
  StaffReturnsPage,
} from './pages/StaffPages';
import {
  AdminAuditsPage,
  AdminDashboardPage,
  AdminInventoryPage,
  AdminProductsPage,
  AdminReportsPage,
  AdminUsersPage,
  AdminWarehousesPage,
} from './pages/AdminPages';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Navbar />
          <Routes>
            {/* Public / Customer Catalogue */}
            <Route path="/" element={<CataloguePage />} />
            <Route path="/products" element={<CataloguePage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/staff/login" element={<LoginPage staffMode />} />
            <Route path="/register" element={<RegisterPage />} />

            {/* Customer Authenticated */}
            <Route path="/checkout" element={<ProtectedRoute roles={['CUSTOMER']}><CheckoutPage /></ProtectedRoute>} />
            <Route path="/orders" element={<ProtectedRoute roles={['CUSTOMER']}><CustomerOrdersPage /></ProtectedRoute>} />
            <Route path="/orders/:id" element={<ProtectedRoute roles={['CUSTOMER', 'SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN']}><OrderTrackingPage /></ProtectedRoute>} />
            <Route path="/orders/:id/confirmation" element={<ProtectedRoute roles={['CUSTOMER']}><OrderConfirmationPage /></ProtectedRoute>} />
            <Route path="/returns" element={<ProtectedRoute roles={['CUSTOMER']}><CustomerReturnsPage /></ProtectedRoute>} />

            {/* Staff */}
            <Route path="/staff/dashboard" element={<ProtectedRoute roles={['SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN']}><StaffDashboardPage /></ProtectedRoute>} />
            <Route path="/staff/orders" element={<ProtectedRoute roles={['SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN']}><StaffOrdersPage /></ProtectedRoute>} />
            <Route path="/staff/inventory" element={<ProtectedRoute roles={['SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN']}><StaffInventoryPage /></ProtectedRoute>} />
            <Route path="/staff/operations" element={<ProtectedRoute roles={['SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN']}><StaffOperationsPage /></ProtectedRoute>} />
            <Route path="/staff/returns" element={<ProtectedRoute roles={['SALESPERSON', 'WAREHOUSE_MANAGER', 'ADMIN']}><StaffReturnsPage /></ProtectedRoute>} />

            {/* Admin */}
            <Route path="/admin/dashboard" element={<ProtectedRoute roles={['ADMIN']}><AdminDashboardPage /></ProtectedRoute>} />
            <Route path="/admin/products" element={<ProtectedRoute roles={['ADMIN']}><AdminProductsPage /></ProtectedRoute>} />
            <Route path="/admin/warehouses" element={<ProtectedRoute roles={['ADMIN']}><AdminWarehousesPage /></ProtectedRoute>} />
            <Route path="/admin/inventory" element={<ProtectedRoute roles={['ADMIN']}><AdminInventoryPage /></ProtectedRoute>} />
            <Route path="/admin/users" element={<ProtectedRoute roles={['ADMIN']}><AdminUsersPage /></ProtectedRoute>} />
            <Route path="/admin/audits" element={<ProtectedRoute roles={['ADMIN']}><AdminAuditsPage /></ProtectedRoute>} />
            <Route path="/admin/reports" element={<ProtectedRoute roles={['ADMIN']}><AdminReportsPage /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
