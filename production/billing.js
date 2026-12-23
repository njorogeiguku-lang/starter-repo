const heading = document.getElementById('heading');
const lede = document.getElementById('lede');
const plansEl = document.getElementById('plans');
const messageEl = document.getElementById('message');

async function loadBillingStatus() {
  try {
    const sessionResponse = await fetch('/api/session', { credentials: 'same-origin' });
    const session = await sessionResponse.json().catch(() => ({}));
    if (session.authRequired && !session.authenticated) {
      heading.textContent = 'Sign in to VEXUSN';
      lede.textContent = 'Your workspace is available after signing in. Payment checkout is being prepared separately.';
      plansEl.innerHTML = '<a class="action" href="/login">Sign in or create an account</a>';
      return;
    }
    const response = await fetch('/api/billing/status', { credentials: 'same-origin' });
    const billing = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(billing.error || 'Billing status is temporarily unavailable.');
    heading.textContent = 'Pesapal integration in progress';
    lede.textContent = billing.message || 'VEXUSN is preparing its Pesapal sandbox payment integration.';
    messageEl.textContent = 'Checkout is disabled. No payment has been requested or taken.';
    plansEl.innerHTML = '<div class="loading">No plans are available for purchase yet. We will enable checkout only after sandbox payment, callback and reconciliation tests pass.</div>';
  } catch (error) {
    heading.textContent = 'Billing temporarily unavailable';
    lede.textContent = error.message || 'Could not load billing status.';
    messageEl.textContent = 'No payment has been taken.';
    plansEl.innerHTML = '';
  }
}

loadBillingStatus();
