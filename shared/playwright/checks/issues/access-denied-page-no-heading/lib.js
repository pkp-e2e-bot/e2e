// Helpers of walk.js. Requiring this file runs nothing.

// readPaymentPage, copied from the PayPal error-page report's kept lib
// (pkp-e2e#352, closed 2026-12-09) so this folder stays self-contained.
const rppSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rppFlat = (s, n = 400) => (s == null ? s : String(s).replace(/\s+/g, " ").trim().slice(0, n));
const rppRel = (u) => (u == null ? u : String(u).replace(/^https?:\/\/[^/]+/, ""));

/** The page as a reader sees it: tab title, headings, breadcrumb, the page's text. */
async function readPaymentPage(page, response) {
  await require("../../../probe").idle(page).catch(() => {});
  await rppSleep(500);
  const dom = await page.evaluate(() => {
    const t = (el) =>
      el
        ? (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim()
        : null;
    const main =
      document.querySelector(".pkp_structure_main") ||
      document.querySelector("main") ||
      document.body;
    return {
      title: document.title,
      h1: [...main.querySelectorAll("h1")].map((h) => t(h)),
      breadcrumb: t(main.querySelector(".cmp_breadcrumbs")),
      breadcrumbCurrent: t(main.querySelector(".cmp_breadcrumbs .current")),
      pageClass: (main.querySelector(".page") || {}).className || null,
      text: t(main.querySelector(".page") || main),
    };
  });
  return {
    url: rppRel(page.url()),
    status: response ? response.status() : null,
    ...dom,
    text: rppFlat(dom.text, 500),
  };
}

module.exports = { readPaymentPage };
