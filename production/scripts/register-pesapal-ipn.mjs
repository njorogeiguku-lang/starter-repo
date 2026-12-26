import { createPesapalClient } from '../pesapal.mjs';

const key = process.env.PESAPAL_CONSUMER_KEY || '';
const secret = process.env.PESAPAL_CONSUMER_SECRET || '';
const site = (process.env.VEXUSN_SITE_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
if (!key || !secret || !site.startsWith('https://') || process.env.PESAPAL_ENV === 'live') {
  throw new Error('Set sandbox credentials and a public HTTPS VEXUSN_SITE_URL. Live mode is disabled.');
}
const client = createPesapalClient({ consumerKey: key, consumerSecret: secret, environment: 'sandbox' });
const ipnUrl = new URL('/api/public/store/pesapal/ipn', site + '/').toString();
const result = await client.registerIpn({ url: ipnUrl, notificationType: 'GET' });
console.log('Pesapal sandbox IPN registered.');
console.log('Set PESAPAL_IPN_ID to:', result.ipnId);
console.log('Registered URL:', result.url);
