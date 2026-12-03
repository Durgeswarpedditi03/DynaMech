import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const CartContext = createContext(null);
const CART_KEY = 'dynamech-cart';

function getSavedCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) || '[]');
  } catch {
    return [];
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(getSavedCart);

  useEffect(() => {
    localStorage.setItem(CART_KEY, JSON.stringify(items));
  }, [items]);

  const addItem = (part) => {
    setItems((current) => {
      const existing = current.find((item) => item._id === part._id);
      if (existing) {
        return current.map((item) =>
          item._id === part._id
            ? { ...item, quantity: Math.min(item.quantity + 1, item.stock) }
            : item
        );
      }

      return [...current, {
        _id: part._id,
        partName: part.partName,
        price: part.price,
        stock: part.quantity,
        quantity: 1
      }];
    });
  };

  const updateQuantity = (_id, quantity) => {
    setItems((current) =>
      current
        .map((item) =>
          item._id === _id
            ? { ...item, quantity: Math.max(1, Math.min(quantity, item.stock)) }
            : item
        )
    );
  };

  const removeItem = (_id) => {
    setItems((current) => current.filter((item) => item._id !== _id));
  };

  const clearCart = () => setItems([]);

  const value = useMemo(() => ({
    items,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotal: items.reduce((total, item) => total + item.price * item.quantity, 0),
    addItem,
    updateQuantity,
    removeItem,
    clearCart
  }), [items]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}
