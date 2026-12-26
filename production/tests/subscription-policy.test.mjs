import test from 'node:test';
import assert from 'node:assert/strict';
import { SUBSCRIPTION_BILLING_POLICY, assertSubscriptionChargeIsAllInclusive } from '../subscription-policy.mjs';

test('subscription policy disables surprise usage and top-up charges', () => {
  assert.equal(SUBSCRIPTION_BILLING_POLICY.automaticOverages, false);
  assert.equal(SUBSCRIPTION_BILLING_POLICY.automaticTopUps, false);
  assert.equal(SUBSCRIPTION_BILLING_POLICY.paidAddOnsWithoutSeparateConsent, false);
  assert.equal(SUBSCRIPTION_BILLING_POLICY.providerCostPassThrough, false);
  assert.equal(SUBSCRIPTION_BILLING_POLICY.paymentProcessingSurcharge, false);
  assert.equal(SUBSCRIPTION_BILLING_POLICY.onAllowanceExhausted, 'pause_until_renewal_or_customer_approved_plan_change');
});

test('checkout charge contains only the agreed subscription amount', () => {
  assert.deepEqual(assertSubscriptionChargeIsAllInclusive({ planAmount: 2500, currency: 'KES' }), {
    amount: 2500, currency: 'KES', lineItems: [{ type: 'subscription', amount: 2500 }]
  });
});

test('checkout rejects any additional line item', () => {
  assert.throws(() => assertSubscriptionChargeIsAllInclusive({
    planAmount: 2500, currency: 'KES', extraLineItems: [{ type: 'ai_overage', amount: 100 }]
  }), /cannot add usage/);
});

test('checkout rejects invalid subscription amounts and currencies', () => {
  assert.throws(() => assertSubscriptionChargeIsAllInclusive({ planAmount: 0, currency: 'KES' }), /fixed subscription amount/);
  assert.throws(() => assertSubscriptionChargeIsAllInclusive({ planAmount: 2500, currency: 'KSH' }), /ISO currency/);
});
