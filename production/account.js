const statusEl = document.getElementById('account-status');
const form = document.getElementById('delete-form');
const messageEl = document.getElementById('delete-message');
const button = document.getElementById('delete-button');
let userId = '';

async function loadAccount() {
  const response = await fetch('/api/session', { credentials: 'same-origin' });
  const session = await response.json().catch(() => ({}));
  if (!session.authRequired || !session.authenticated || !session.user?.id) {
    location.replace('/login');
    return;
  }
  userId = session.user.id;
  statusEl.textContent = `Signed in as ${session.user.email || 'your VEXUSN account'}.`;
  const healthResponse = await fetch('/api/health');
  const health = await healthResponse.json().catch(() => ({}));
  if (!healthResponse.ok || !health.accountDeletionConfigured) {
    statusEl.textContent += ' Account deletion is not available until the server is fully configured.';
    button.disabled = true;
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  messageEl.textContent = '';
  if (!confirm('Permanently delete this account and its workspace data? This cannot be undone.')) return;
  button.disabled = true;
  try {
    const response = await fetch('/api/account/delete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password: document.getElementById('current-password').value,
        confirmation: document.getElementById('delete-confirmation').value
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Account deletion could not be completed.');
    try {
      if (userId) localStorage.removeItem(`vexusn-assistant-history-${userId}`);
    } catch {}
    location.replace('/login?account=deleted');
  } catch (error) {
    messageEl.textContent = error.message || 'Account deletion could not be completed.';
    button.disabled = false;
  }
});

loadAccount().catch(() => {
  statusEl.textContent = 'Could not load your account. Refresh the page and try again.';
});

