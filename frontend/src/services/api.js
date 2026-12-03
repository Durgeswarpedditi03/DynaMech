const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
export const AUTH_TOKEN_KEY = 'dynamech-token';
export const AUTH_USER_KEY = 'dynamech-user';

let sparePartsRequest;

export const api = {
  baseUrl: API_BASE,
  async request(path, options = {}) {
    const { headers = {}, ...requestOptions } = options;
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const isFormData = requestOptions.body instanceof FormData;
    const response = await fetch(`${API_BASE}${path}`, {
      ...requestOptions,
      headers: {
        ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      }
    });

    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : await response.text();

    if (!response.ok) {
      const message = typeof payload === 'string' ? payload : payload?.message || 'Request failed';
      throw new Error(message);
    }

    return payload;
  },
  loginCustomer(payload) {
    return this.request('/api/login', { method: 'POST', body: JSON.stringify(payload) });
  },
  loginAdmin(payload) {
    return this.request('/api/admin-login', { method: 'POST', body: JSON.stringify(payload) });
  },
  loginWorker(payload) {
    return this.request('/api/workers/login', { method: 'POST', body: JSON.stringify(payload) });
  },
  registerWorker(payload) {
    return this.request('/api/workers/register', { method: 'POST', body: payload });
  },
  getWorkerProfile() {
    return this.request('/api/workers/me');
  },
  getWorkerReviews() {
    return this.request('/api/workers/reviews');
  },
  updateWorkerProfile(payload) {
    return this.request('/api/workers/me', { method: 'PATCH', body: JSON.stringify(payload) });
  },
  getWorkerJobs() {
    return this.request('/api/workers/jobs');
  },
  updateWorkerJob(kind, jobId, payload) {
    return this.request(`/api/workers/jobs/${kind}/${jobId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },
  setWorkerAvailability(available) {
    return this.request('/api/workers/availability', { method: 'PATCH', body: JSON.stringify({ available }) });
  },
  shareWorkerLocation(latitude, longitude) {
    return this.request('/api/workers/location', { method: 'PATCH', body: JSON.stringify({ latitude, longitude }) });
  },
  getCustomerDashboard() {
    return this.request('/api/me/dashboard');
  },
  getCustomerVehicles() {
    return this.request('/api/me/vehicles');
  },
  getCustomerProfile() {
    return this.request('/api/me/profile');
  },
  updateCustomerProfile(payload) {
    return this.request('/api/me/profile', { method: 'PATCH', body: JSON.stringify(payload) });
  },
  changePassword(payload) {
    return this.request('/api/me/change-password', { method: 'POST', body: JSON.stringify(payload) });
  },
  addVehicle(payload) {
    return this.request('/api/me/vehicles', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateVehicle(vehicleId, payload) {
    return this.request(`/api/me/vehicles/${vehicleId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },
  deleteVehicle(vehicleId) {
    return this.request(`/api/me/vehicles/${vehicleId}`, { method: 'DELETE' });
  },
  cancelRepairRequest(requestId) {
    return this.request(`/api/me/requests/${requestId}/cancel`, { method: 'POST' });
  },
  cancelOrder(orderId) {
    return this.request(`/api/me/orders/${orderId}/cancel`, { method: 'POST' });
  },
  listPayments() {
    return this.request('/api/me/payments');
  },
  listReviews() {
    return this.request('/api/me/reviews');
  },
  createReview(payload) {
    return this.request('/api/me/reviews', { method: 'POST', body: JSON.stringify(payload) });
  },
  listComplaints() {
    return this.request('/api/me/complaints');
  },
  createComplaint(payload) {
    return this.request('/api/me/complaints', { method: 'POST', body: JSON.stringify(payload) });
  },
  requestPasswordReset(payload) {
    return this.request('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify(payload) });
  },
  resetPassword(payload) {
    return this.request('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) });
  },
  getAdminDashboard() {
    return this.request('/api/admin/dashboard');
  },
  listAdminCustomers() {
    return this.request('/api/admin/customers');
  },
  getAdminCustomerDetails(customerId) {
    return this.request(`/api/admin/customers/${customerId}`);
  },
  updateAdminCustomerStatus(customerId, active) {
    return this.request(`/api/admin/customers/${customerId}/status`, { method: 'PATCH', body: JSON.stringify({ active }) });
  },
  listAdminWorkers(role) {
    return this.request(`/api/admin/workers/${role}`);
  },
  async openWorkerDocument(role, workerId, filename) {
    const preview = window.open('about:blank', '_blank');
    if (!preview) throw new Error('Allow pop-ups to view the worker document');
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    try {
      const response = await fetch(`${API_BASE}/api/workers/${role}/${workerId}/documents/${encodeURIComponent(filename)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) throw new Error('Could not open worker document');
      const url = URL.createObjectURL(await response.blob());
      preview.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      preview.close();
      throw error;
    }
  },
  updateWorkerApproval(role, workerId, status) {
    return this.request(`/api/admin/workers/${role}/${workerId}/approval`, { method: 'PATCH', body: JSON.stringify({ status }) });
  },
  listAdminRepairs() {
    return this.request('/api/admin/requests');
  },
  assignMechanic(requestId, mechanicId) {
    return this.request(`/api/admin/requests/${requestId}/assign`, { method: 'PATCH', body: JSON.stringify({ mechanicId }) });
  },
  updateRepairStatus(requestId, status) {
    return this.request(`/api/admin/requests/${requestId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  },
  quoteRepairRequest(requestId, estimatedCost) {
    return this.request(`/api/admin/requests/${requestId}/quote`, { method: 'PATCH', body: JSON.stringify({ estimatedCost }) });
  },
  listAdminOrders() {
    return this.request('/api/admin/orders');
  },
  assignDeliveryBoy(orderId, deliveryBoyId) {
    return this.request(`/api/admin/orders/${orderId}/assign`, { method: 'PATCH', body: JSON.stringify({ deliveryBoyId }) });
  },
  updateOrderStatus(orderId, status) {
    return this.request(`/api/admin/orders/${orderId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
  },
  createSparePart(payload) {
    return this.request('/api/spare-parts', { method: 'POST', body: JSON.stringify(payload) });
  },
  updateSparePart(partId, payload) {
    return this.request(`/api/spare-parts/${partId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },
  deleteSparePart(partId) {
    return this.request(`/api/spare-parts/${partId}`, { method: 'DELETE' });
  },
  listAdminRatings() {
    return this.request('/api/admin/ratings');
  },
  listAdminComplaints() {
    return this.request('/api/admin/complaints');
  },
  updateComplaint(complaintId, payload) {
    return this.request(`/api/admin/complaints/${complaintId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },
  listAdminPayments() {
    return this.request('/api/admin/payments');
  },
  markAdminPaymentPaid(paymentId) {
    return this.request(`/api/admin/payments/${paymentId}/mark-paid`, { method: 'PATCH' });
  },
  getAdminLocations() {
    return this.request('/api/admin/locations');
  },
  getAdminProfile() {
    return this.request('/api/admin/profile');
  },
  updateAdminProfile(payload) {
    return this.request('/api/admin/profile', { method: 'PATCH', body: JSON.stringify(payload) });
  },
  registerCustomer(payload) {
    return this.request('/api/register', { method: 'POST', body: JSON.stringify(payload) });
  },
  submitServiceRequest(payload) {
    return this.request('/api/service-request', { method: 'POST', body: JSON.stringify(payload) });
  },
  listSpareParts() {
    if (!sparePartsRequest) {
      sparePartsRequest = this.request('/api/spare-parts').catch((error) => {
        sparePartsRequest = null;
        throw error;
      });
    }

    return sparePartsRequest;
  },
  createOrder(payload) {
    return this.request('/api/orders', { method: 'POST', body: JSON.stringify(payload) })
      .then((result) => {
        sparePartsRequest = null;
        return result;
      });
  },
  checkoutCart(items, deliveryAddress, paymentMethod = 'COD') {
    return this.request('/api/orders/checkout', {
      method: 'POST',
      body: JSON.stringify({ items, deliveryAddress, paymentMethod })
    }).then((result) => {
      sparePartsRequest = null;
      return result;
    });
  },
  createRazorpayOrder(items, deliveryAddress) {
    return this.request('/api/payments/razorpay/order', {
      method: 'POST',
      body: JSON.stringify({ items, deliveryAddress })
    });
  },
  verifyRazorpayPayment(payload) {
    return this.request('/api/payments/razorpay/verify', {
      method: 'POST',
      body: JSON.stringify(payload)
    }).then((result) => {
      sparePartsRequest = null;
      return result;
    });
  },
  createRepairRazorpayOrder(repairRequestId) {
    return this.request('/api/payments/repair/razorpay/order', {
      method: 'POST',
      body: JSON.stringify({ repairRequestId })
    });
  },
  createRepairCodPayment(repairRequestId) {
    return this.request('/api/payments/repair/cod', {
      method: 'POST',
      body: JSON.stringify({ repairRequestId })
    });
  },
  listCustomerRequests() {
    return this.request('/api/my-requests');
  }
};
