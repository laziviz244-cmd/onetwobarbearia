import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

// Read-only integration tests exercise the deployed public access policy.
const client = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
);

describe("Public settings access", () => {
  it("allows clients to read business hours for booking", async () => {
    const { data, error } = await client.from("app_settings")
      .select("key, value").eq("key", "business_hours").single();
    expect(error).toBeNull();
    expect(data?.key).toBe("business_hours");
    expect(data?.value).toHaveProperty("monday");
  });

  it("does not expose contact, banner, or other settings publicly", async () => {
    const { data, error } = await client.from("app_settings").select("key");
    expect(error).toBeNull();
    expect(data?.map(row => row.key)).toEqual(["business_hours"]);
  });
});