import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_ROUTES, SETTINGS_ROUTES, parseAppRoute, routeForPage } from "./routes.js";

test("each application module resolves to a canonical slug", () => {
  Object.entries(APP_ROUTES)
    .filter(([tab]) => tab !== "pengaturan")
    .forEach(([tab, route]) => {
      assert.deepEqual(parseAppRoute(route), {
        tab, settingsTab: "identity", canonicalPath: route,
      });
    });
});

test("settings subtabs have distinct canonical slugs", () => {
  Object.entries(SETTINGS_ROUTES).forEach(([settingsTab, route]) => {
    assert.deepEqual(parseAppRoute(route), {
      tab: "pengaturan", settingsTab, canonicalPath: route,
    });
    assert.equal(routeForPage("pengaturan", settingsTab), route);
  });
});

test("root, legacy settings route and unknown paths resolve to slugs", () => {
  assert.equal(parseAppRoute("/").canonicalPath, APP_ROUTES.dashboard);
  assert.equal(parseAppRoute("/pengaturan/").canonicalPath, SETTINGS_ROUTES.identity);
  assert.equal(parseAppRoute("/pengaturan").canonicalPath, SETTINGS_ROUTES.identity);
  assert.equal(parseAppRoute("/tidak-ada").canonicalPath, APP_ROUTES.dashboard);
});
