// Paid AI and media calls are opt-in. Any missing, malformed, or unexpected value fails closed.
export function paidServicesEnabled() {
  return process.env.VEXUSN_PAID_SERVICES_ENABLED === "true";
}
