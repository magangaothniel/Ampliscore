import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright-core");
export const site = "https://ampliscore.app";
export const staging = "https://ampliscore-staging.vercel.app";

export async function publicBrowser(t) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  return browser;
}

export async function signedOutPage(browser, width, origins = [site]) {
  const page = await browser.newPage({
    viewport: { width, height: 844 }, timezoneId: "America/Chicago", serviceWorkers: "block",
  });
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET" || !origins.includes(url.origin) ||
        url.pathname.startsWith("/api/")) return route.abort();
    return route.continue();
  });
  return page;
}
