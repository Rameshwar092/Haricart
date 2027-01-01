import { describe, expect, it } from "vitest";
import { applySeo } from "./_core/seo";

const page = `<head><title>Home</title><meta name="description" content="d" /></head>`;

describe("search engine tags", () => {
  it("gives public pages their own canonical address and title", () => {
    expect(applySeo(page, "/").html).toContain('rel="canonical" href="https://haricartx.com/"');
    const terms = applySeo(page, "/terms-and-conditions/");
    expect(terms.html).toContain('href="https://haricartx.com/terms"');
    expect(terms.html).toContain("<title>Terms and Conditions – HariCartX</title>");
  });
  it("keeps private and unknown pages out of Google", () => {
    for (const path of ["/admin", "/shop/register", "/orders", "/profile", "/track/5", "/rider/register/abc", "/nothing"]) expect(applySeo(page, path).index).toBe(false);
  });
  it("adds the verification code only to the home page and only when it looks valid", () => {
    const env = { GOOGLE_SITE_VERIFICATION: "abcDEF1234567890" } as NodeJS.ProcessEnv;
    expect(applySeo(page, "/", env).html).toContain('name="google-site-verification"');
    expect(applySeo(page, "/terms", env).html).not.toContain("google-site-verification");
    expect(applySeo(page, "/", { GOOGLE_SITE_VERIFICATION: '"><script>' } as NodeJS.ProcessEnv).html).not.toContain("<script>");
  });
});
