import { expect, test } from "vitest";
import config from "../src-tauri/tauri.conf.json";

// Book pages are same-origin blob: iframes; this policy is all that keeps their scripts off.
const policy = new Map(
  config.app.security.csp.split(";").map((rule) => {
    const [name, ...sources] = rule.trim().split(/\s+/);
    return [name, sources] as const;
  }),
);

test("only the app's own scripts may run", () => {
  expect(policy.get("script-src")).toEqual(["'self'"]);
  expect(policy.get("default-src")).toEqual(["'self'"]);
});

test("books cannot embed plugins, post forms or reach the network", () => {
  expect(policy.get("object-src")).toEqual(["'none'"]);
  expect(policy.get("form-action")).toEqual(["'none'"]);
  for (const sources of policy.values()) {
    expect(sources.some((s) => /^https?:\/\/(?!(ipc|asset)\.localhost$)/.test(s))).toBe(
      false,
    );
  }
});
