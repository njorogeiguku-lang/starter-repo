const PLAN_DEFINITIONS = Object.freeze({
  starter: Object.freeze({
    label: 'Starter',
    capabilities: ['Everyday assistance', 'Basic drafting', 'Standard workspace help'],
    limits: Object.freeze({ requestsPerMinute: 5, outputTokens: 800 })
  }),
  plus: Object.freeze({
    label: 'Plus',
    capabilities: ['Longer conversations', 'Deeper writing and planning', 'Expanded usage'],
    limits: Object.freeze({ requestsPerMinute: 12, outputTokens: 1600 })
  }),
  professional: Object.freeze({
    label: 'Professional',
    capabilities: ['Advanced analysis', 'Complex document generation', 'Higher usage allowance'],
    limits: Object.freeze({ requestsPerMinute: 24, outputTokens: 3000 })
  }),
  enterprise: Object.freeze({
    label: 'Enterprise',
    capabilities: ['Highest configured reasoning tier', 'Complex multi-step work', 'Organization-level AI controls'],
    limits: Object.freeze({ requestsPerMinute: 40, outputTokens: 5000 })
  })
});

export const AI_PLAN_IDS = Object.freeze(Object.keys(PLAN_DEFINITIONS));

export function getAiPlan(value) {
  const plan = typeof value === 'string' && Object.hasOwn(PLAN_DEFINITIONS, value.toLowerCase())
    ? value.toLowerCase()
    : 'starter';
  const definition = PLAN_DEFINITIONS[plan];
  return {
    plan,
    label: definition.label,
    capabilities: [...definition.capabilities],
    limits: { ...definition.limits }
  };
}

export function selectAiModel(plan, env = process.env) {
  const normalized = getAiPlan(plan).plan;
  const envKey = `VEXUSN_AI_MODEL_${normalized.toUpperCase()}`;
  // Paid tiers only use a distinct model when an operator explicitly configures it.
  // Otherwise use the shared model; plan limits still apply.
  return env[envKey] || env.OPENAI_MODEL || 'gpt-6-luna';
}
