import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_PLAN_IDS, getAiPlan, selectAiModel } from '../ai-tiers.mjs';

test('the supported AI plans are explicit and stable', () => {
  assert.deepEqual(AI_PLAN_IDS, ['starter', 'plus', 'professional', 'enterprise']);
});

test('unknown or malformed plans safely fall back to Starter', () => {
  assert.equal(getAiPlan('unknown').plan, 'starter');
  assert.equal(getAiPlan(null).plan, 'starter');
  assert.equal(getAiPlan('ENTERPRISE').plan, 'enterprise');
});

test('higher tiers expose progressively larger server-side limits', () => {
  const starter = getAiPlan('starter').limits;
  const plus = getAiPlan('plus').limits;
  const professional = getAiPlan('professional').limits;
  const enterprise = getAiPlan('enterprise').limits;
  assert.ok(starter.requestsPerMinute < plus.requestsPerMinute);
  assert.ok(plus.requestsPerMinute < professional.requestsPerMinute);
  assert.ok(professional.requestsPerMinute < enterprise.requestsPerMinute);
  assert.ok(starter.outputTokens < plus.outputTokens);
  assert.ok(plus.outputTokens < professional.outputTokens);
  assert.ok(professional.outputTokens < enterprise.outputTokens);
});

test('model routing uses an explicit plan-specific model when configured', () => {
  assert.equal(selectAiModel('professional', {
    VEXUSN_AI_MODEL_PROFESSIONAL: 'advanced-model',
    OPENAI_MODEL: 'shared-model'
  }), 'advanced-model');
});

test('model routing falls back to the shared configured model without inventing a paid model', () => {
  assert.equal(selectAiModel('enterprise', { OPENAI_MODEL: 'shared-model' }), 'shared-model');
});

test('Starter routing remains available with the zero-cost default configuration', () => {
  assert.equal(selectAiModel('starter', {}), 'gpt-6-luna');
});
