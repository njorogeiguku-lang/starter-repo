import test from 'node:test';
import assert from 'node:assert/strict';
import { createPesapalClient, PESAPAL_SANDBOX_BASE_URL } from '../production/pesapal.mjs';

const trackingId = 'b945e4af-80a5-4ec1-8706-e03f8332fb04';
function fakeFetch(routes, calls) {
  return async (url, options) => {
    calls.push({ url: String(url), options });
    const route = routes.find(item => String(url).includes(item.match));
    if (!route) throw new Error('Unexpected sandbox endpoint');
    return new Response(JSON.stringify(route.data), { status: route.httpStatus || 200, headers: { 'content-type': 'application/json' } });
  };
}
function clientFor(routes, calls = [], extras = {}) {
  return createPesapalClient({
    consumerKey: 'sandbox-key', consumerSecret: 'sandbox-secret',
    fetchImpl: fakeFetch(routes, calls), ...extras
  });
}

test('Pesapal client is sandbox-only and cannot be switched to live', () => {
  assert.throws(() => createPesapalClient({ consumerKey: 'k', consumerSecret: 's', environment: 'live' }), /sandbox-only/);
  assert.throws(() => createPesapalClient({ consumerKey: 'k', consumerSecret: 's', baseUrl: 'https://pay.pesapal.com/v3' }), /sandbox-only/);
  assert.equal(PESAPAL_SANDBOX_BASE_URL, 'https://cybqa.pesapal.com/pesapalv3');
});

test('sandbox credentials are required and never sent in URL parameters', async () => {
  assert.throws(() => createPesapalClient({ consumerKey: '', consumerSecret: '' }), /Configure Pesapal sandbox credentials/);
  const calls = [];
  const client = clientFor([{ match: '/api/Auth/RequestToken', data: { status: '200', token: 'token-1', expiryDate: new Date(Date.now() + 240_000).toISOString() } }], calls);
  await client.registerIpn({ url: 'https://staging.example.test/pesapal/ipn' }).catch(() => {});
  assert.equal(new URL(calls[0].url).search, '');
  assert.equal(calls[0].options.body.includes('sandbox-secret'), true);
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('token is cached and refreshed before its expiry window', async () => {
  let now = Date.now(), tokenCalls = 0;
  const calls = [];
  const fetchImpl = async url => {
    calls.push(String(url));
    if (String(url).includes('/RequestToken')) {
      tokenCalls++;
      return new Response(JSON.stringify({ status: '200', token: 'token-'+tokenCalls, expiryDate: new Date(now + 120_000).toISOString() }));
    }
    return new Response(JSON.stringify({ status: '200', ipn_id: 'ipn-12345678', ipn_status: 1 }));
  };
  const client = createPesapalClient({ consumerKey: 'k', consumerSecret: 's', fetchImpl, now: () => now });
  await client.registerIpn({ url: 'https://staging.example.test/ipn' });
  await client.registerIpn({ url: 'https://staging.example.test/ipn' });
  assert.equal(tokenCalls, 1);
  now += 100_000;
  await client.registerIpn({ url: 'https://staging.example.test/ipn' });
  assert.equal(tokenCalls, 2);
});

test('IPN registration rejects localhost and non-HTTPS destinations', async () => {
  const client = clientFor([]);
  await assert.rejects(client.registerIpn({ url: 'http://staging.example.test/ipn' }), /public HTTPS/);
  await assert.rejects(client.registerIpn({ url: 'https://localhost/ipn' }), /public HTTPS/);
});

test('IPN registration accepts active Pesapal notification ID', async () => {
  const calls = [];
  const client = clientFor([
    { match: '/RequestToken', data: { status: '200', token: 'token', expiryDate: new Date(Date.now()+240_000).toISOString() } },
    { match: '/RegisterIPN', data: { status: '200', ipn_id: 'ipn-12345678', ipn_status: 1 } }
  ], calls);
  const result = await client.registerIpn({ url: 'https://staging.example.test/pesapal/ipn' });
  assert.equal(result.ipnId, 'ipn-12345678');
  assert.equal(JSON.parse(calls[1].options.body).ipn_notification_type, 'GET');
});

test('order submission validates money, reference, callback and contact before network call', async () => {
  const calls = [];
  const client = clientFor([], calls);
  const valid = {
    reference: 'VX-ORDER-1001', currency: 'KES', amount: 1250,
    description: 'Test order', callbackUrl: 'https://staging.example.test/paid',
    notificationId: 'ipn-12345678', billingAddress: { phone_number: '+254700000000', country_code: 'KE' }
  };
  await assert.rejects(client.submitOrder({ ...valid, amount: 0 }), /amount is invalid/);
  await assert.rejects(client.submitOrder({ ...valid, reference: 'bad/ref' }), /Merchant reference/);
  await assert.rejects(client.submitOrder({ ...valid, callbackUrl: 'http://staging.example.test/paid' }), /public HTTPS/);
  await assert.rejects(client.submitOrder({ ...valid, billingAddress: {} }), /email address or phone number/);
  assert.equal(calls.length, 0);
});

test('order submission only returns Pesapal sandbox checkout host', async () => {
  const calls = [];
  const client = clientFor([
    { match: '/RequestToken', data: { status: '200', token: 'token', expiryDate: new Date(Date.now()+240_000).toISOString() } },
    { match: '/SubmitOrderRequest', data: { status: '200', order_tracking_id: trackingId, merchant_reference: 'VX-ORDER-1001', redirect_url: 'https://cybqa.pesapal.com/pesapaliframe/PesapalIframe3/Index/?OrderTrackingId='+trackingId } }
  ], calls);
  const result = await client.submitOrder({
    reference: 'VX-ORDER-1001', currency: 'KES', amount: 1250,
    description: 'Test order', callbackUrl: 'https://staging.example.test/paid',
    notificationId: 'ipn-12345678', billingAddress: { phone_number: '+254700000000' }
  });
  assert.equal(result.trackingId, trackingId);
  assert.equal(new URL(result.redirectUrl).hostname, 'cybqa.pesapal.com');
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.amount, 1250);
  assert.equal(body.currency, 'KES');
  assert.equal(body.notification_id, 'ipn-12345678');
});

test('order submission rejects a forged external checkout URL', async () => {
  const client = clientFor([
    { match: '/RequestToken', data: { status: '200', token: 'token', expiryDate: new Date(Date.now()+240_000).toISOString() } },
    { match: '/SubmitOrderRequest', data: { status: '200', order_tracking_id: trackingId, merchant_reference: 'VX-ORDER-1001', redirect_url: 'https://attacker.example/pay' } }
  ]);
  await assert.rejects(client.submitOrder({
    reference: 'VX-ORDER-1001', currency: 'KES', amount: 1250,
    description: 'Test order', callbackUrl: 'https://staging.example.test/paid',
    notificationId: 'ipn-12345678', billingAddress: { phone_number: '+254700000000' }
  }), /untrusted sandbox checkout URL/);
});

test('payment status only parses exact matching tracking ID and preserves unpaid status codes', async () => {
  const calls = [];
  const client = clientFor([
    { match: '/RequestToken', data: { status: '200', token: 'token', expiryDate: new Date(Date.now()+240_000).toISOString() } },
    { match: '/GetTransactionStatus', data: { status: '200', order_tracking_id: trackingId, merchant_reference: 'VX-ORDER-1001', status_code: 2, amount: 1250, currency: 'KES', payment_status_description: 'Failed' } }
  ], calls);
  const status = await client.getTransactionStatus(trackingId);
  assert.equal(status.statusCode, 2);
  assert.equal(status.merchantReference, 'VX-ORDER-1001');
  assert.match(calls[1].url, /orderTrackingId=/);
  await assert.rejects(client.getTransactionStatus('not-a-tracking-id'), /Invalid Pesapal tracking ID/);
});

test('upstream errors are sanitized and do not expose provider response content', async () => {
  const client = createPesapalClient({
    consumerKey: 'k', consumerSecret: 's',
    fetchImpl: async () => new Response(JSON.stringify({ status: '500', message: 'secret details' }), { status: 200 })
  });
  await assert.rejects(client.registerIpn({ url: 'https://staging.example.test/ipn' }), error => {
    assert.equal(error.message, 'Pesapal sandbox request failed.');
    assert.equal(error.message.includes('secret details'), false);
    return true;
  });
});

test('concurrent API calls share one token request under load', async () => {
  let tokenCalls = 0, statusCalls = 0;
  const fetchImpl = async url => {
    if (String(url).includes('/RequestToken')) {
      tokenCalls++;
      await new Promise(resolve => setTimeout(resolve, 15));
      return new Response(JSON.stringify({ status: '200', token: 'shared-token', expiryDate: new Date(Date.now()+240_000).toISOString() }));
    }
    if (String(url).includes('/GetTransactionStatus')) {
      statusCalls++;
      return new Response(JSON.stringify({ status: '200', order_tracking_id: trackingId, merchant_reference: 'VX-LOAD-1', status_code: 0, amount: 12.5, currency: 'KES' }));
    }
    throw new Error('Unexpected endpoint');
  };
  const client = createPesapalClient({ consumerKey: 'k', consumerSecret: 's', fetchImpl });
  const results = await Promise.all(Array.from({length: 1000}, () => client.getTransactionStatus(trackingId)));
  assert.equal(results.length, 1000);
  assert.equal(tokenCalls, 1);
  assert.equal(statusCalls, 1000);
  assert.ok(results.every(result => result.statusCode === 0));
});

test('parallel invalid payment inputs are rejected without outbound calls', async () => {
  let calls = 0;
  const client = createPesapalClient({
    consumerKey: 'k', consumerSecret: 's',
    fetchImpl: async () => { calls++; throw new Error('network must not be reached'); }
  });
  const outcomes = await Promise.allSettled(Array.from({length: 300}, () => client.submitOrder({
    reference: 'bad/reference', currency: 'KES', amount: -1,
    description: 'invalid', callbackUrl: 'http://localhost/return',
    notificationId: 'invalid', billingAddress: {}
  })));
  assert.ok(outcomes.every(item => item.status === 'rejected'));
  assert.equal(calls, 0);
});

test('pending Pesapal status is represented as unpaid even when amount fields are absent', async () => {
  const client = clientFor([
    { match: '/RequestToken', data: { status: '200', token: 'token', expiryDate: new Date(Date.now()+240_000).toISOString() } },
    { match: '/GetTransactionStatus', data: { status: '200', order_tracking_id: trackingId, status_code: 0, error: { message: 'Pending Payment' } } }
  ]);
  const result = await client.getTransactionStatus(trackingId);
  assert.equal(result.statusCode, 0);
  assert.equal(result.amount, null);
  assert.equal(result.currency, null);
  assert.equal(result.merchantReference, null);
});

test('unknown Pesapal tracking IDs are not misclassified as pending payments', async () => {
  const client = clientFor([
    { match: '/RequestToken', data: { status: '200', token: 'token', expiryDate: new Date(Date.now()+240_000).toISOString() } },
    { match: '/GetTransactionStatus', data: { status: '500', order_tracking_id: trackingId, status_code: 0, error: { message: 'Invalid order id provided' } } }
  ]);
  await assert.rejects(client.getTransactionStatus(trackingId), /sandbox request failed/);
});
