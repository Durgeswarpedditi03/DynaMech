import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Minus, Plus, Trash2, ShoppingBag } from 'lucide-react';
import { useCart } from '../context/CartContext.jsx';
import { api } from '../services/api';
import { loadRazorpay } from '../services/razorpay';

export default function Cart() {
  const { items, subtotal, updateQuantity, removeItem, clearCart } = useCart();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('COD');
  const navigate = useNavigate();

  const handleCheckout = async () => {
    setError('');
    setSuccess('');
    setIsCheckingOut(true);

    try {
      const lineItems = items.map((item) => ({ partName: item.partName, quantity: item.quantity }));
      if (paymentMethod === 'COD') {
        const result = await api.checkoutCart(lineItems, deliveryAddress, 'COD');
        clearCart();
        setSuccess(`${result.orders.length} item(s) ordered. Pay on delivery.`);
        return;
      }

      const order = await api.createRazorpayOrder(lineItems, deliveryAddress);
      await loadRazorpay();
      if (!window.Razorpay) throw new Error('Online payment is unavailable right now');
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'DynaMech',
        description: 'Spare parts order',
        order_id: order.orderId,
        prefill: {
          name: order.customer.name,
          email: order.customer.email,
          contact: order.customer.phone
        },
        handler: async (response) => {
          setIsCheckingOut(true);
          try {
            const result = await api.verifyRazorpayPayment(response);
            clearCart();
            setSuccess(`${result.orders.length} item(s) ordered and payment confirmed.`);
          } catch (requestError) {
            setError(requestError.message);
          } finally {
            setIsCheckingOut(false);
          }
        },
        modal: {
          ondismiss: () => setIsCheckingOut(false)
        }
      });
      checkout.on('payment.failed', (response) => {
        setError(response.error?.description || 'Payment failed. You can try again or choose Cash on Delivery.');
        setIsCheckingOut(false);
      });
      checkout.open();
    } catch (requestError) {
      setError(requestError.message);
      setIsCheckingOut(false);
    } finally {
      if (paymentMethod === 'COD') setIsCheckingOut(false);
    }
  };

  return (
    <section className="section-shell cart-shell">
      <div className="section-heading split-heading">
        <div>
          <div className="eyebrow">Shopping cart</div>
          <h2>Your Spare Parts</h2>
        </div>
        <Link to="/spare-parts" className="btn btn-secondary small">Continue shopping</Link>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {success && (
        <div className="cart-success">
          <p className="form-success" role="status">{success}</p>
          <button type="button" className="btn btn-primary small" onClick={() => navigate('/dashboard')}>
            View dashboard
          </button>
        </div>
      )}

      {items.length === 0 && !success ? (
        <div className="empty-cart">
          <ShoppingBag size={38} />
          <h3>Your cart is empty</h3>
          <p>Add spare parts before checking out.</p>
          <Link to="/spare-parts" className="btn btn-primary small">Browse spare parts</Link>
        </div>
      ) : items.length > 0 ? (
        <div className="cart-layout">
          <div className="cart-items">
            {items.map((item) => (
              <article className="cart-item" key={item._id}>
                <div>
                  <h3>{item.partName}</h3>
                  <p>₹{item.price} each · {item.stock} available</p>
                </div>
                <div className="quantity-controls" aria-label={`Quantity for ${item.partName}`}>
                  <button type="button" aria-label="Decrease quantity" onClick={() => updateQuantity(item._id, item.quantity - 1)}>
                    <Minus size={14} />
                  </button>
                  <span>{item.quantity}</span>
                  <button type="button" aria-label="Increase quantity" disabled={item.quantity >= item.stock} onClick={() => updateQuantity(item._id, item.quantity + 1)}>
                    <Plus size={14} />
                  </button>
                </div>
                <strong>₹{item.price * item.quantity}</strong>
                <button type="button" className="remove-item" aria-label={`Remove ${item.partName}`} onClick={() => removeItem(item._id)}>
                  <Trash2 size={17} />
                </button>
              </article>
            ))}
          </div>

          <aside className="cart-summary">
            <h3>Order summary</h3>
            <div><span>Subtotal</span><strong>₹{subtotal}</strong></div>
            <label className="cart-field"><span>Delivery address</span><textarea value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} minLength={8} placeholder="House, street, city, PIN code" required /></label>
            <label className="cart-field"><span>Payment method</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="COD">Cash on Delivery</option><option value="Razorpay">Pay online with Razorpay</option></select></label>
            <hr />
            <div className="cart-total"><span>Total</span><strong>₹{subtotal}</strong></div>
            <button type="button" className="btn btn-primary full" onClick={handleCheckout} disabled={isCheckingOut || deliveryAddress.trim().length < 8}>
              {isCheckingOut ? 'Processing...' : paymentMethod === 'COD' ? 'Place order' : 'Pay and place order'}
            </button>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
