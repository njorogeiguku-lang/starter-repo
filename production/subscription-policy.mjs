export const SUBSCRIPTION_BILLING_POLICY = Object.freeze({
  automaticOverages: false,
  automaticTopUps: false,
  paidAddOnsWithoutSeparateConsent: false,
  providerCostPassThrough: false,
  paymentProcessingSurcharge: false,
  onAllowanceExhausted: 'pause_until_renewal_or_customer_approved_plan_change'
});

export function assertSubscriptionChargeIsAllInclusive({ planAmount, currency, extraLineItems = [] }) {
  if (!Number.isSafeInteger(planAmount) || planAmount <= 0) {
    throw new TypeError('A valid fixed subscription amount is required.');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new TypeError('A valid ISO currency code is required.');
  }
  if (!Array.isArray(extraLineItems) || extraLineItems.length > 0) {
    throw new Error('Subscription checkout cannot add usage, processing, model, or other extra charges.');
  }
  return Object.freeze({
    amount: planAmount,
    currency,
    lineItems: Object.freeze([{ type: 'subscription', amount: planAmount }])
  });
}
