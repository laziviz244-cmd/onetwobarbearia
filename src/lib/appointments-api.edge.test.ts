/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

function loadHandler() {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [{ id: "own-appointment", user_id: "u" }], error: null }),
  };
  const from = vi.fn(() => query);
  let handler: ((request: Request) => Promise<Response>) | undefined;
  const source = readFileSync(`${process.cwd()}/supabase/functions/appointments-api/index.ts`, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(compiled, {
    exports: {},
    require: () => ({ createClient: () => ({ from }) }),
    Deno: { env: { get: () => "test-only" }, serve: (callback: typeof handler) => { handler = callback; } },
    Response,
    console,
  });
  if (!handler) throw new Error("Handler not registered");
  return { handler, from, query };
}

describe("appointments-api legacy session regression", () => {
  it("accepts the existing one-character session and restricts the query to its exact owner", async () => {
    const { handler, query } = loadHandler();
    const response = await handler(new Request("https://example.test", {
      method: "POST", headers: { "x-user-id": "u" }, body: JSON.stringify({ action: "list_mine" }),
    }));
    expect(response.status).toBe(200);
    expect(query.eq).toHaveBeenCalledExactlyOnceWith("user_id", "u");
    expect(await response.json()).toEqual({ data: [{ id: "own-appointment", user_id: "u" }] });
  });

  it.each([undefined, "", "   "])("still rejects a missing or empty session (%s) without querying appointments", async (userId) => {
    const { handler, from } = loadHandler();
    const response = await handler(new Request("https://example.test", {
      method: "POST", headers: userId === undefined ? {} : { "x-user-id": userId },
      body: JSON.stringify({ action: "list_mine" }),
    }));
    expect(response.status).toBe(401);
    expect(from).not.toHaveBeenCalled();
  });
});