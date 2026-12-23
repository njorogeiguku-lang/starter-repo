import test from "node:test";
import assert from "node:assert/strict";
import { paidServicesEnabled } from "../spend-policy.mjs";

test("paid services remain disabled unless explicitly set to true", () => {
  const previous = process.env.VEXUSN_PAID_SERVICES_ENABLED;
  try {
    for (const value of [undefined, "", "false", "TRUE", "1", "yes"]) {
      if (value === undefined) delete process.env.VEXUSN_PAID_SERVICES_ENABLED;
      else process.env.VEXUSN_PAID_SERVICES_ENABLED = value;
      assert.equal(paidServicesEnabled(), false, `expected ${String(value)} to fail closed`);
    }
    process.env.VEXUSN_PAID_SERVICES_ENABLED = "true";
    assert.equal(paidServicesEnabled(), true);
  } finally {
    if (previous === undefined) delete process.env.VEXUSN_PAID_SERVICES_ENABLED;
    else process.env.VEXUSN_PAID_SERVICES_ENABLED = previous;
  }
});
