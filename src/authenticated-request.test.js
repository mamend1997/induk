import assert from "node:assert/strict";
import { test } from "node:test";
import { authenticatedPost, authenticatedPostBlob } from "./authenticated-request.js";

const messages = {
  unavailable: "offline",
  invalidResponse: "invalid response",
  unexpectedContentType: "unexpected content type",
  failed: "request failed",
};

test("reports when a Pages SPA fallback responds instead of the administrator API", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<!doctype html><html></html>", {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });

  try {
    await assert.rejects(
      authenticatedPost({ async getIdToken() { return "token"; } }, "/api/admin", { action: "list-users" }, messages),
      /unexpected content type/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refreshes the Firebase ID token once after an unauthorized response", async () => {
  const originalFetch = globalThis.fetch;
  const tokenCalls = [];
  const requests = [];
  const user = {
    async getIdToken(forceRefresh) {
      tokenCalls.push(forceRefresh);
      return forceRefresh ? "fresh-token" : "cached-token";
    },
  };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return requests.length === 1
      ? new Response(JSON.stringify({ error: "expired" }), { status: 401 })
      : new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  try {
    assert.deepEqual(
      await authenticatedPost(user, "/api/admin", { action: "list-subjects" }, messages),
      { ok: true },
    );
    assert.deepEqual(tokenCalls, [false, true]);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].options.headers.Authorization, "Bearer fresh-token");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("does not refresh the Firebase ID token for non-authentication errors", async () => {
  const originalFetch = globalThis.fetch;
  const tokenCalls = [];
  globalThis.fetch = async () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 });

  try {
    await assert.rejects(
      authenticatedPost({
        async getIdToken(forceRefresh) { tokenCalls.push(forceRefresh); return "token"; },
      }, "/api/admin", { action: "list-users" }, messages),
      /forbidden/,
    );
    assert.deepEqual(tokenCalls, [false]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refreshes the token and returns the response blob for authenticated downloads", async () => {
  const originalFetch = globalThis.fetch;
  const tokenCalls = [];
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return requests === 1
      ? new Response(JSON.stringify({ error: "expired" }), { status: 401 })
      : new Response(new Blob(["photo bytes"], { type: "image/jpeg" }), { status: 200 });
  };

  try {
    const blob = await authenticatedPostBlob({
      async getIdToken(forceRefresh) { tokenCalls.push(forceRefresh); return "token"; },
    }, "/api/photo-storage", { action: "download" }, messages);
    assert.equal(await blob.text(), "photo bytes");
    assert.equal(blob.type, "image/jpeg");
    assert.deepEqual(tokenCalls, [false, true]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
