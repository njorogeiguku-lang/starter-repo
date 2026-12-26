const SANDBOX_BASE_URL = 'https://cybqa.pesapal.com/pesapalv3';
const TOKEN_PATH = '/api/Auth/RequestToken';
const IPN_PATH = '/api/URLSetup/RegisterIPN';
const ORDER_PATH = '/api/Transactions/SubmitOrderRequest';
const STATUS_PATH = '/api/Transactions/GetTransactionStatus';

function inputError(message) {
  return Object.assign(new Error(message), { code: 'PESAPAL_INVALID_INPUT' });
}
function safeUrl(value, label) {
  let parsed;
  try { parsed = new URL(value); } catch { throw inputError(`${label} must be a public HTTPS URL.`); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    throw inputError(`${label} must be a public HTTPS URL.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || /^127\./.test(host) || host === '::1') {
    throw inputError(`${label} must use a public HTTPS hostname.`);
  }
  return parsed.toString();
}
function assertReference(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,50}$/.test(value)) {
    throw inputError('Merchant reference must be 1–50 safe characters.');
  }
}
function assertTrackingId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw inputError('Invalid Pesapal tracking ID.');
  }
}
function assertBillingAddress(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw inputError('Billing contact details are required.');
  const email = typeof value.email_address === 'string' ? value.email_address.trim() : '';
  const phone = typeof value.phone_number === 'string' ? value.phone_number.trim() : '';
  if (!email && !phone) throw inputError('A customer email address or phone number is required.');
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw inputError('Invalid customer email address.');
  if (phone && (phone.length > 32 || !/^\+?[0-9 ()-]{7,32}$/.test(phone))) throw inputError('Invalid customer phone number.');
  const clean = {};
  for (const key of ['email_address', 'phone_number', 'country_code', 'first_name', 'middle_name', 'last_name', 'line_1', 'line_2', 'city', 'state', 'zip_code']) {
    if (typeof value[key] === 'string' && value[key].trim()) clean[key] = value[key].trim().slice(0, 120);
  }
  return clean;
}

export function createPesapalClient({
  consumerKey = process.env.PESAPAL_CONSUMER_KEY,
  consumerSecret = process.env.PESAPAL_CONSUMER_SECRET,
  environment = process.env.PESAPAL_ENV || 'sandbox',
  baseUrl = SANDBOX_BASE_URL,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  timeoutMs = 12_000
} = {}) {
  if (environment !== 'sandbox' || baseUrl !== SANDBOX_BASE_URL) {
    throw new Error('VEXUSN Pesapal integration is sandbox-only. Live mode is deliberately disabled.');
  }
  if (typeof consumerKey !== 'string' || !consumerKey.trim() || typeof consumerSecret !== 'string' || !consumerSecret.trim()) {
    throw new Error('Configure Pesapal sandbox credentials on the server.');
  }
  if (typeof fetchImpl !== 'function') throw new Error('A server-side fetch implementation is required.');

  let cachedToken = '';
  let tokenExpiresAt = 0;
  let tokenPromise = null;

  async function request(path, { method = 'GET', token, body, query } = {}) {
    const url = new URL(baseUrl + path);
    if (query) for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        method, headers, signal: controller.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      const data = await response.json().catch(() => null);
      const pendingPayment = path === STATUS_PATH && data?.status_code === 0 && data?.error?.message === 'Pending Payment';
      if (!response.ok || !data || (data.status !== undefined && String(data.status) !== '200' && !pendingPayment)) {
        throw Object.assign(new Error('Pesapal sandbox request failed.'), { code: 'PESAPAL_UPSTREAM_ERROR', status: response.status });
      }
      return data;
    } catch (error) {
      if (error?.code === 'PESAPAL_UPSTREAM_ERROR') throw error;
      throw Object.assign(new Error('Pesapal sandbox is unavailable. Retry safely.'), { code: 'PESAPAL_NETWORK_ERROR' });
    } finally {
      clearTimeout(timer);
    }
  }

  async function getToken() {
    if (cachedToken && tokenExpiresAt > now() + 30_000) return cachedToken;
    if (tokenPromise) return tokenPromise;
    tokenPromise = (async () => {
      const data = await request(TOKEN_PATH, {
        method: 'POST',
        body: { consumer_key: consumerKey, consumer_secret: consumerSecret }
      });
      if (typeof data.token !== 'string' || !data.token || !Number.isFinite(Date.parse(data.expiryDate))) {
        throw Object.assign(new Error('Pesapal returned an invalid sandbox token.'), { code: 'PESAPAL_BAD_RESPONSE' });
      }
      cachedToken = data.token;
      tokenExpiresAt = Date.parse(data.expiryDate);
      return cachedToken;
    })();
    try { return await tokenPromise; }
    finally { tokenPromise = null; }
  }

  return Object.freeze({
    async registerIpn({ url, notificationType = 'GET' }) {
      const publicUrl = safeUrl(url, 'IPN URL');
      if (!['GET', 'POST'].includes(notificationType)) throw inputError('IPN notification type must be GET or POST.');
      const data = await request(IPN_PATH, {
        method: 'POST', token: await getToken(),
        body: { url: publicUrl, ipn_notification_type: notificationType }
      });
      if (typeof data.ipn_id !== 'string' || !data.ipn_id || Number(data.ipn_status) !== 1) {
        throw Object.assign(new Error('Pesapal did not activate the sandbox IPN URL.'), { code: 'PESAPAL_BAD_RESPONSE' });
      }
      return { ipnId: data.ipn_id, url: publicUrl, notificationType };
    },

    async submitOrder({ reference, currency, amount, description, callbackUrl, notificationId, billingAddress, cancellationUrl }) {
      assertReference(reference);
      if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw inputError('Currency must be a three-letter uppercase ISO code.');
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) throw inputError('Payment amount is invalid.');
      if (typeof description !== 'string' || !description.trim() || description.trim().length > 100) throw inputError('Payment description must be 1–100 characters.');
      if (typeof notificationId !== 'string' || notificationId.length < 8 || notificationId.length > 100) throw inputError('A registered Pesapal IPN ID is required.');
      const body = {
        id: reference, currency, amount, description: description.trim(),
        callback_url: safeUrl(callbackUrl, 'Callback URL'),
        notification_id: notificationId,
        billing_address: assertBillingAddress(billingAddress)
      };
      if (cancellationUrl) body.cancellation_url = safeUrl(cancellationUrl, 'Cancellation URL');
      const data = await request(ORDER_PATH, { method: 'POST', token: await getToken(), body });
      let redirect;
      try { redirect = new URL(data.redirect_url); } catch { throw Object.assign(new Error('Pesapal returned an invalid checkout URL.'), { code: 'PESAPAL_BAD_RESPONSE' }); }
      if (redirect.protocol !== 'https:' || redirect.hostname !== 'cybqa.pesapal.com' || !redirect.pathname.startsWith('/pesapaliframe/')) {
        throw Object.assign(new Error('Pesapal returned an untrusted sandbox checkout URL.'), { code: 'PESAPAL_BAD_RESPONSE' });
      }
      if (typeof data.order_tracking_id !== 'string' || !data.order_tracking_id || data.merchant_reference !== reference) {
        throw Object.assign(new Error('Pesapal returned an incomplete sandbox order.'), { code: 'PESAPAL_BAD_RESPONSE' });
      }
      return { trackingId: data.order_tracking_id, merchantReference: data.merchant_reference, redirectUrl: redirect.toString() };
    },

    async getTransactionStatus(trackingId) {
      assertTrackingId(trackingId);
      const data = await request(STATUS_PATH, { token: await getToken(), query: { orderTrackingId: trackingId } });
      if (data.order_tracking_id !== trackingId || !Number.isInteger(data.status_code)) {
        throw Object.assign(new Error('Pesapal returned an incomplete transaction status.'), { code: 'PESAPAL_BAD_RESPONSE' });
      }
      const pendingPayment = data.status_code === 0 && data.error?.message === 'Pending Payment';
      if (!pendingPayment && (!Number.isFinite(Number(data.amount)) || typeof data.currency !== 'string' || typeof data.merchant_reference !== 'string')) {
        throw Object.assign(new Error('Pesapal returned an incomplete transaction status.'), { code: 'PESAPAL_BAD_RESPONSE' });
      }
      return {
        trackingId: data.order_tracking_id,
        merchantReference: typeof data.merchant_reference === 'string' ? data.merchant_reference : null,
        statusCode: data.status_code,
        amount: pendingPayment ? null : Number(data.amount),
        currency: typeof data.currency === 'string' ? data.currency : null,
        confirmationCode: typeof data.confirmation_code === 'string' ? data.confirmation_code : null,
        paymentMethod: typeof data.payment_method === 'string' ? data.payment_method : null,
        description: typeof data.description === 'string' ? data.description.slice(0, 500) : ''
      };
    }
  });
}

export const PESAPAL_SANDBOX_BASE_URL = SANDBOX_BASE_URL;
