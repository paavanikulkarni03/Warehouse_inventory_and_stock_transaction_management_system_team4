import React, { createContext, useContext, useState } from 'react';

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    try {
      const saved = localStorage.getItem('wi_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const persist = (next) => {
    setItems(next);
    localStorage.setItem('wi_cart', JSON.stringify(next));
  };

  const addItem = (product, quantity = 1) => {
    const qty = Math.max(1, Number(quantity));
    const existing = items.find((i) => i.productId === product.product_id);
    if (existing) {
      persist(
        items.map((i) =>
          i.productId === product.product_id ? { ...i, quantity: i.quantity + qty } : i
        )
      );
    } else {
      persist([
        ...items,
        {
          productId: product.product_id,
          name: product.name,
          category: product.category,
          price: Number(product.price),
          quantity: qty,
        },
      ]);
    }
  };

  const updateQuantity = (productId, quantity) => {
    const qty = Number(quantity);
    if (qty <= 0) {
      persist(items.filter((i) => i.productId !== productId));
    } else {
      persist(items.map((i) => (i.productId === productId ? { ...i, quantity: qty } : i)));
    }
  };

  const removeItem = (productId) => {
    persist(items.filter((i) => i.productId !== productId));
  };

  const clearCart = () => persist([]);

  const totalAmount = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <CartContext.Provider
      value={{ items, addItem, updateQuantity, removeItem, clearCart, totalAmount, totalCount }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
