/**
 * The website is one index.html for every page, so search tags that differ by page
 * are added here. Only the public pages may appear in Google.
 */
export const SITE_URL = "https://haricartx.com";

const PAGES: Record<string, { title?: string; description?: string }> = {
  "/": {},
  "/privacy": { title: "Privacy Policy – HariCartX", description: "How HariCartX collects, uses and protects your information." },
  "/terms": { title: "Terms and Conditions – HariCartX", description: "Terms for ordering from HariCartX." },
  "/delete-account": { title: "Delete Your Account – HariCartX", description: "How to ask HariCartX to delete your account and data." },
};
/** Other addresses that show the same page. */
const ALIASES: Record<string, string> = { "/privacy-policy": "/privacy", "/terms-and-conditions": "/terms" };

export function applySeo(template: string, requestPath: string, env: NodeJS.ProcessEnv = process.env) {
  const clean = requestPath.length > 1 ? requestPath.replace(/\/+$/, "") : requestPath;
  const path = ALIASES[clean] ?? clean;
  const page = PAGES[path];
  // Product pages may be indexed; account, order, admin and unknown pages may not.
  const index = Boolean(page) || /^\/product\/[a-z0-9-]+$/i.test(path);
  if (!index) return { index, html: template };

  let html = template;
  if (page?.title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${page.title}</title>`);
  if (page?.description) html = html.replace(/(<meta name="description" content=")[^"]*(")/, `$1${page.description}$2`);
  const tags = [`<link rel="canonical" href="${SITE_URL}${path}" />`];
  const code = env.GOOGLE_SITE_VERIFICATION?.trim();
  if (path === "/" && code && /^[A-Za-z0-9_-]{10,100}$/.test(code)) tags.push(`<meta name="google-site-verification" content="${code}" />`);
  return { index, html: html.replace("</head>", `    ${tags.join("\n    ")}\n  </head>`) };
}
