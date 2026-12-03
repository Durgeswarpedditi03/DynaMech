import { Wrench } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AUTH_TOKEN_KEY } from '../services/api';
import { useCart } from '../context/CartContext.jsx';

export default function SparePartCard({ part }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { addItem, items } = useCart();
  const inStock = part.quantity > 0;
  const cartItem = items.find((item) => item._id === part._id);

  const handleAddToCart = () => {
    if (!localStorage.getItem(AUTH_TOKEN_KEY)) {
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    addItem(part);
  };

  return (
    <article className="part-card">
      <div className="part-art">
        {part.imageUrl ? <img src={part.imageUrl} alt={part.partName} /> : <Wrench size={34} aria-hidden="true" />}
      </div>
      <div className="part-body">
        <div className="part-label-row">
          <span>Spare part</span>
          <span className={inStock ? 'stock ok' : 'stock warn'}>{inStock ? `${part.quantity} in stock` : 'Out of stock'}</span>
        </div>
        <h3>{part.partName}</h3>
        <p>{part.description}</p>
        <div className="part-buy-row">
          <strong>₹{part.price}</strong>
        </div>
        <button
          type="button"
          className="btn btn-primary small full"
          onClick={handleAddToCart}
          disabled={!inStock || (cartItem && cartItem.quantity >= part.quantity)}
        >
          {!inStock ? 'Out of stock' : cartItem ? `In cart (${cartItem.quantity})` : 'Add to cart'}
        </button>
      </div>
    </article>
  );
}
