// U41 claim check, housekeeping chunk I08A (2026-12-08): the incidentals row on the contributor form's errors after a
// contributor-type switch (OJS `main` dcfdba86d1/14abf99a20, 2026-12-07; first seen with
// shared/playwright/checks/sync/pkp-lib-13993/walk.js legs `switch`, `switchcore`).
// Spec: docs/specs/U41-contributors-and-affiliations.md: Fields rows "Contributor Type" … "Country" (lines 84–90),
// Rule 4 "Add and edit" and Rule 4a (lines 137–184), retired A18; footnotes c and o.
// Records; asserts nothing: the reader judges.
//
// Run (the U41 fleet, all three apps in one process; two runs, which may run at once):
//   PROBE_FEATURE=U41 PROBE_AGENT=ccI08A PROBE_RUN=r1 node bin/probe.js all shared/playwright/checks/U41/I08A/i08a.js
//   PROBE_FEATURE=U41 PROBE_AGENT=ccI08A PROBE_RUN=r2 node bin/probe.js all shared/playwright/checks/U41/I08A/i08a.js
//   On a slot that runs fix trials, run one app per process under its lock instead (2026-12-08 runs):
//   bin/app-lock.sh shared ojs -- env PROBE_FEATURE=U41 PROBE_AGENT=ccI08A PROBE_RUN=r1 node bin/probe.js ojs <this script>
//   PART=switch,form,rule4,api narrows (default: all four). No other script or file is read; each run seeds its own
//   scratch context (tag prefix u41i08a, English and French under every language column) with a manager and an
//   author; publicknowledge and the roster are never touched. The registry lookup is answered empty, so a typed
//   institution is offered as itself.
// Outputs (.reports/U41/ccI08A/): <part>-<nn>-<step>-<run>-<app>.{json,png} (screen() snapshots and shots),
// facts-<part>-<run>-<app>.json (one key per step), run-<run>-<app>-*.json (the kit's run record).
//
//   switch  the row itself, on the wizard's Contributors step (the author, a draft) and the workflow's Contributors
//           (the manager): "Add Contributor", "Person", Email and Country left empty, "Save"; then "Anonymous" or
//           "Organization or group": each field's marker and message, the foot, the "Go to …" list and "Save"; then
//           each field typed into (or typed and emptied again), and "Save" pressed once it is enabled. Cases:
//           anon, anonclear, org, orgclear, full (an empty Person save, then "Anonymous"), anonfirst (the control).
//           The wizard step is left once with the panel open and typed into (goto away): what asked.
//   form    Fields rows 84–90 as the manager: the type radios and guidance, the field set, markers and `required`
//           per type, the language buttons, the empty saves per type, a Person without Family Name or French name,
//           without Email, a bad Email; an Organization without Email, without Country; Anonymous with a role only;
//           the switch keeping typed text and the save discarding it (and A4's ROR ID); the Country list; A16.
//   rule4   Rule 4: "Edit" prefilled; "Save" (the request's keys, the row in place, Preview); "Close" and Escape
//           with a change, on "Edit" and on "Add Contributor" (notices, dialogs, the list before and after a
//           reload); A24's refused "Add Contributor" left by "Close".
//   api     Rule 4a, in the manager's session (the page's CSRF token) and with an API key (Bearer, curl): fields left
//           out, an email sent empty, the type left out, sent empty, a type no type has, the record sent back as
//           read, a CRediT degree outside the three; each read in the answer, a GET, the stored rows, and the
//           list and "Edit" after a reload.
const { execFileSync } = require("child_process");
const {
  forEachApp,
  launch,
  signIn,
  screen,
  shot,
  record,
  idle,
  tag,
  sql,
  apiAs,
  serverLog,
  note,
} = require("../../../probe");

const ALL = ["switch", "form", "rule4", "api"];
const PARTS = (process.env.PART || ALL.join(",")).split(",");
const RUN = process.env.PROBE_RUN || "r0";
const T = 30_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s, n = 800) =>
  s == null ? s : String(s).replace(/\s+/g, " ").trim().slice(0, n);
const FORM_DIALOG = /^(Add Contributor|Edit)$/;
const ROBIN = {
  givenName: "Robin",
  familyName: "Okafor",
  email: "robin@example.test",
  country: "CA",
};
const CREDIT = (s) => `https://credit.niso.org/contributor-roles/${s}/`;

forEachApp(async (app) => {
  const A = app.name;
  const log = (...a) => console.log(`[i08a ${RUN} ${A}]`, ...a);
  const facts = {};
  let part = "";
  const fact = (k, v) => {
    facts[part] = facts[part] || {};
    facts[part][k] = v;
    log(`${part}.${k}: ${flat(JSON.stringify(v), 1500)}`);
    record(`facts-${part}`, facts[part]);
  };
  const cu = (ctx, p = "") => `/index.php/${ctx}/en${p}`;

  // ------------------------------------------------------------------ seeding
  const t = tag("u41i08a");
  const LOC = ["en", "fr_CA"];
  const C = { t, path: t, mg: `${t}mg`, au: `${t}au` };
  await app.api.createContext({
    tag: t,
    users: [
      {
        username: C.mg,
        roles: ["manager"],
        givenName: "Mona",
        familyName: "Manager",
        email: `${t}mg@mail.test`,
      },
      {
        username: C.au,
        roles: ["author"],
        givenName: "Ada",
        familyName: "Author",
        email: `${t}au@mail.test`,
      },
    ],
    context: {
      name: `U41 I08A ${t}`,
      contactName: "Paula Principal",
      contactEmail: `principal${t}@mail.test`,
      supportedLocales: LOC,
      supportedFormLocales: LOC,
      supportedSubmissionLocales: LOC,
    },
  });
  const mkSub = async (key, extra = {}) => {
    const s = await app.api.createSubmission({
      tag: `${t}${key}`,
      context: C.path,
      submitter: C.au,
      title: `I08A ${key} ${t}`,
      ...extra,
    });
    return {
      id: s.submissionId,
      pub: s.publicationId,
      contributors: s.contributors || [],
    };
  };

  // ------------------------------------------------------------------ browser and traffic
  const { page, close } = await launch(app);
  const dialogs = [];
  page.on("dialog", async (d) => {
    dialogs.push({
      at: Date.now(),
      type: d.type(),
      message: flat(d.message(), 300),
    });
    await (d.type() === "beforeunload" ? d.accept() : d.dismiss()).catch(
      () => {},
    );
  });
  await page.route("https://api.ror.org/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ items: [] }),
    }),
  );
  const writes = [];
  const pageErrors = [];
  page.on("pageerror", (e) =>
    pageErrors.push({ at: Date.now(), message: flat(e.message, 300) }),
  );
  page.on("response", async (r) => {
    const u = r.url();
    const m = r.request().method();
    if (!/\/api\/v1\//.test(u) || /_test\//.test(u) || m === "GET") return;
    const e = {
      at: Date.now(),
      op: r.request().headers()["x-http-method-override"] || m,
      url: u.split("?")[0].replace(/^.*\/api\/v1\//, ""),
      status: r.status(),
    };
    if (r.status() >= 400) e.answer = flat(await r.text().catch(() => ""), 600);
    if (/\/contributors/.test(u)) {
      const sent = new URLSearchParams(r.request().postData() || "");
      e.sentKeys = [
        ...new Set([...sent.keys()].map((k) => k.replace(/\[.*$/, ""))),
      ];
      e.sentType = sent.get("contributorType");
      e.sentEmail = sent.get("email");
      e.sentCountry = sent.get("country");
    }
    writes.push(e);
  });
  const since = (list, t0) =>
    list.filter((x) => x.at >= t0).map(({ at, ...x }) => x);

  let stepNo = 0;
  const snap = async (name) => {
    const n = `${part}-${String(++stepNo).padStart(2, "0")}-${name}`;
    let s;
    try {
      s = await screen(page);
    } catch (e) {
      s = { url: page.url(), error: flat(e.message, 300) };
    }
    record(n, s);
    await shot(page, n).catch(() => {});
    return { ...s, file: n };
  };
  const step = async (key, fn) => {
    const t0 = Date.now();
    try {
      await fn();
    } catch (e) {
      fact(`${key} ERROR`, flat(e.stack || e.message, 900));
      await snap(`${key}-error`);
      const d = page.getByRole("dialog", { name: FORM_DIALOG });
      if (await d.count().catch(() => 0))
        await d
          .getByRole("button", { name: "Close", exact: true })
          .first()
          .click({ timeout: 3000 })
          .catch(() => {});
      await sleep(700);
    }
    const w = since(writes, t0);
    const dl = since(dialogs, t0);
    const pe = since(pageErrors, t0);
    if (w.length || dl.length || pe.length)
      fact(`${key} traffic`, { writes: w, browserDialogs: dl, pageErrors: pe });
  };

  // ------------------------------------------------------------------ readers of the screen
  const panel = () => page.locator(".contributorsListPanel:visible").first();
  const formDialog = () => page.getByRole("dialog", { name: FORM_DIALOG });
  const readList = async () => {
    const root = panel();
    await root.waitFor({ timeout: T }).catch(() => {});
    return root
      .evaluate((el) => {
        const vis = (n) =>
          !!(n.offsetWidth || n.offsetHeight || n.getClientRects().length);
        const items = [...el.querySelectorAll(".listPanel__item")];
        return {
          rows: items
            .filter(vis)
            .map((i) => i.innerText.replace(/\s+/g, " ").trim()),
          empty: el.innerText.includes("No items found."),
        };
      })
      .catch((e) => ({ error: flat(e.message, 200) }));
  };
  const readForm = async (dialog = formDialog()) =>
    dialog
      .evaluate((d) => {
        const vis = (n) =>
          !!(n.offsetWidth || n.offsetHeight || n.getClientRects().length);
        const fields = [...d.querySelectorAll(".pkpFormField")].filter(
          (f) => vis(f) && !f.parentElement.closest(".pkpFormField"),
        );
        return {
          fields: fields.map((f) => {
            const label = f.querySelector("legend, label, .pkpFormFieldLabel");
            return {
              label: label ? label.innerText.replace(/\s+/g, " ").trim() : null,
              star: f.querySelectorAll(".pkpFormFieldLabel__required").length,
              controls: [...f.querySelectorAll("input, select, textarea")]
                .filter(vis)
                .slice(0, 4)
                .map((c) => ({
                  type: c.type,
                  name: c.name,
                  required: c.hasAttribute("required"),
                  value:
                    c.type === "checkbox" || c.type === "radio"
                      ? undefined
                      : c.tagName === "SELECT"
                        ? (c.options[c.selectedIndex] || {}).text
                        : c.value,
                  checked:
                    c.type === "checkbox" || c.type === "radio"
                      ? c.checked
                      : undefined,
                  label:
                    c.labels && c.labels[0]
                      ? c.labels[0].innerText.replace(/\s+/g, " ").trim()
                      : undefined,
                })),
              errors: [...f.querySelectorAll(".pkpFieldError")]
                .filter(vis)
                .map((x) => x.innerText.replace(/\s+/g, " ").trim()),
            };
          }),
          foot: [...d.querySelectorAll(".pkpFormPage__footer")]
            .map((x) => x.innerText.replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .slice(0, 2),
          errorList: [...d.querySelectorAll("button, a, li")]
            .map((b) =>
              (b.getAttribute("aria-label") || b.textContent || "")
                .replace(/\s+/g, " ")
                .trim(),
            )
            .filter((s) => /^Go to |^Jump to next error$/.test(s)),
          save: (() => {
            const b = [...d.querySelectorAll("button")].find(
              (x) => x.innerText.trim() === "Save",
            );
            return b ? { disabled: b.disabled } : null;
          })(),
          locales: [...d.querySelectorAll(".pkpFormLocales button")].map((b) =>
            b.innerText.replace(/\s+/g, " ").trim(),
          ),
        };
      })
      .catch((e) => ({ error: flat(e.message, 200) }));
  const pick = (
    form,
    re = /Contributor Type|Given Name|Family Name|Preferred|Organization Name|Email|Country|ORCID|Contributor Roles|ROR ID|Homepage/,
  ) =>
    (form.fields || [])
      .filter((f) => re.test(f.label || ""))
      .map((f) => ({
        label: f.label,
        star: f.star,
        required: (f.controls[0] || {}).required,
        value: f.controls
          .filter((c) => c.type !== "radio" && c.type !== "checkbox")
          .map((c) => c.value)[0],
        checked: f.controls.filter((c) => c.checked).map((c) => c.label),
        errors: f.errors.length ? f.errors : undefined,
      }));
  const summary = (form) => ({
    fields: pick(form),
    foot: form.foot,
    errorList: form.errorList,
    save: form.save,
    labels: (form.fields || []).map((f) => f.label),
    error: form.error,
  });

  // ------------------------------------------------------------------ surfaces
  const openWorkflow = async (sub) => {
    await page.goto(
      cu(
        C.path,
        `/dashboard/editorial?workflowSubmissionId=${sub.id}&workflowMenuKey=publication_${sub.pub}_contributors`,
      ),
    );
    await idle(page);
    await panel()
      .waitFor({ timeout: T })
      .catch(() => {});
    await idle(page);
  };
  const openWizard = async (sub) => {
    await page.goto(cu(C.path, `/submission?id=${sub.id}`));
    await idle(page);
    for (
      let i = 0;
      i < 5 &&
      !(await panel()
        .isVisible()
        .catch(() => false));
      i++
    ) {
      const next = page.getByRole("button", { name: "Continue", exact: true });
      if (!(await next.count())) break;
      await next.first().click();
      await idle(page);
      await sleep(800);
    }
    await panel().waitFor({ timeout: T });
    await idle(page);
  };
  const row = (text) =>
    panel().locator(".listPanel__item").filter({ hasText: text });
  const openAdd = async () => {
    await panel()
      .getByRole("button", { name: "Add Contributor", exact: true })
      .click();
    const d = page.getByRole("dialog", { name: "Add Contributor" });
    await d
      .locator('input[name="email"]')
      .waitFor({ timeout: T })
      .catch(() => {});
    await idle(page);
    await sleep(400);
    return d;
  };
  const openEditAt = async (r) => {
    await r.getByRole("button", { name: "Edit", exact: true }).click();
    const d = page.getByRole("dialog", { name: "Edit", exact: true });
    await d
      .locator('input[name="email"]')
      .waitFor({ timeout: T })
      .catch(() => {});
    await idle(page);
    await sleep(500);
    return d;
  };
  const openEdit = async (text) => openEditAt(row(text).first());
  /** "Save" as a user meets it: pressed only when enabled; the write it sent and whether the window stays. */
  const save = async (d) => {
    const before = await readForm(d);
    if (before.save && before.save.disabled) {
      const trial = await d
        .getByRole("button", { name: "Save", exact: true })
        .click({ trial: true, timeout: 1500 })
        .then(
          () => "actionable",
          () => "not actionable",
        );
      return { pressed: false, disabled: true, trial };
    }
    const t0 = Date.now();
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await sleep(900);
    await idle(page);
    await sleep(500);
    const open = (await d.count()) > 0;
    return {
      pressed: true,
      window: open ? "open" : "closed",
      sent: since(writes, t0).filter((w) => /contributors/.test(w.url)),
    };
  };
  const leave = async (d, by = "Close") => {
    const t0 = Date.now();
    if (by === "Escape") await d.locator('input[name="email"]').press("Escape");
    else
      await d
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click();
    await sleep(2500);
    const s = await snap(`left-by-${by.toLowerCase()}`);
    return {
      by,
      formStillOpen: (await formDialog().count()) > 0,
      okOrCancelShown: await page
        .locator('[role="dialog"]:visible, [role="alertdialog"]:visible')
        .getByRole("button", { name: /^(OK|Cancel|Yes|No)$/ })
        .count(),
      notices: s.notices,
      browserDialogs: since(dialogs, t0),
    };
  };
  const type = async (d, label) => {
    await d.getByRole("radio", { name: label, exact: true }).check();
    await sleep(500);
  };
  const fill = async (d, name, v) =>
    d.locator(`[name="${name}"]`).first().fill(v);
  const country = async (d, label = "Canada") =>
    label === ""
      ? d.locator('select[name="country"]').selectOption({ index: 0 })
      : d.locator('select[name="country"]').selectOption({ label });
  const tick = async (d, role = "Author", on = true) => {
    const c = d.getByRole("checkbox", { name: role, exact: true });
    if (on) await c.check();
    else await c.uncheck();
  };
  const affField = (d) => d.locator("#contributor-affiliations");
  const addTyped = async (d, text) => {
    const s = affField(d).locator("input.pkpAutosuggest__input");
    await s.click();
    await s.pressSequentially(text, { delay: 20 });
    await sleep(900);
    await idle(page);
    await affField(d)
      .locator("li.autosuggest__results-item")
      .filter({ hasText: text })
      .first()
      .click();
    await sleep(300);
    await affField(d).getByRole("button", { name: "Add", exact: true }).click();
    await sleep(500);
  };
  const readEdit = async (d) => ({
    type: await d
      .locator('input[name="contributorType"]:checked')
      .getAttribute("value")
      .catch(() => null),
    givenName: await d
      .locator('input[name="givenName-en"]')
      .inputValue({ timeout: 2000 })
      .catch(() => "(absent)"),
    familyName: await d
      .locator('input[name="familyName-en"]')
      .inputValue({ timeout: 2000 })
      .catch(() => "(absent)"),
    organizationName: await d
      .locator('input[name="organizationName-en"]')
      .inputValue({ timeout: 2000 })
      .catch(() => "(absent)"),
    email: await d
      .locator('input[name="email"]')
      .inputValue({ timeout: 2000 })
      .catch(() => "(absent)"),
    country: await d
      .locator('select[name="country"]')
      .evaluate((s) => (s.options[s.selectedIndex] || {}).text || "")
      .catch(() => "(absent)"),
    affiliations: await affField(d)
      .locator("tbody tr")
      .allInnerTexts()
      .then((r) => r.map((x) => flat(x, 120)))
      .catch(() => null),
  });
  const stored = (pub) =>
    sql(
      app,
      `select a.author_id, a.seq, coalesce(a.contributor_type, '(null)'), coalesce(a.email, '(null)'),
        coalesce((select string_agg(s.setting_name || '.' || s.locale || '=' || left(coalesce(s.setting_value, ''), 40), '; ' order by s.setting_name, s.locale) from author_settings s where s.author_id = a.author_id and coalesce(s.setting_value, '') <> ''), ''),
        (select count(*) from author_affiliations f where f.author_id = a.author_id),
        (select coalesce(string_agg(cr.credit_role_identifier || ':' || coalesce(ccr.credit_degree, '-'), ',' order by cr.credit_role_identifier), '') from credit_contributor_roles ccr join credit_roles cr using (credit_role_id) where ccr.contributor_id = a.author_id)
        from authors a where a.publication_id = ${pub} order by a.seq, a.author_id`,
    )
      .split("\n")
      .filter(Boolean);
  const count = (pub) =>
    Number(
      sql(app, `select count(*) from authors where publication_id = ${pub}`),
    );

  const parts = {};

  // ---------------------------------------------------------------- switch
  parts.switch = async () => {
    const W = await mkSub("w", { submitted: false });
    const F = await mkSub("f");
    fact("seed", { W, F });
    /** One case on one surface. `r` collects a read after each move. */
    const runCase = async (surface, kase) => {
      const key = `${surface}-${kase}`;
      const r = {};
      const read = async (k) => {
        await snap(`${key}-${k}`);
        r[k] = summary(await readForm());
      };
      const d = await openAdd();
      const pub = surface === "wizard" ? W.pub : F.pub;
      const n0 = count(pub);
      const stamp = `${kase}${String(Date.now()).slice(-4)}`;
      if (kase === "anonfirst") {
        await type(d, "Anonymous");
        r.saveEmpty = await save(d);
        await read("anon-empty-save");
        await tick(d);
        await sleep(300);
        await read("anon-role-ticked");
        r.save = await save(d);
      } else if (kase === "full") {
        r.personPreselected = await d
          .getByRole("radio", { name: "Person", exact: true })
          .isChecked();
        r.saveEmpty = await save(d);
        await read("person-empty-save");
        await type(d, "Anonymous");
        await read("switched-anonymous");
        // Back to "Person" and again "Anonymous": is the hidden Given Name's message kept or dropped?
        await type(d, "Person");
        await read("back-to-person-untouched");
        await type(d, "Anonymous");
        await read("anonymous-again-untouched");
        await tick(d);
        await sleep(300);
        await read("role-ticked");
        await fill(d, "email", `${stamp}@example.test`);
        await country(d);
        await sleep(300);
        await read("email-country-filled");
        r.save = await save(d);
        if (r.save.disabled) {
          await type(d, "Person");
          await read("back-to-person");
          await fill(d, "givenName-en", `Full${stamp}`);
          await sleep(300);
          await read("given-typed");
          await type(d, "Anonymous");
          await read("anonymous-again");
          r.saveAfterGiven = await save(d);
        }
      } else {
        await type(d, "Person");
        await fill(d, "givenName-en", `Sam${stamp}`);
        await tick(d);
        await sleep(300);
        r.save1 = await save(d);
        await read("person-saved-without-email-country");
        const to = kase.startsWith("anon")
          ? "Anonymous"
          : "Organization or group";
        await type(d, to);
        await read(`switched-${to.split(" ")[0].toLowerCase()}`);
        r.saveRightAfterSwitch = await save(d);
        if (to === "Organization or group") {
          await fill(d, "organizationName-en", `Org${stamp}`);
          await sleep(300);
          await read("org-name-typed");
        }
        if (kase === "anon" || kase === "org") {
          // Country first, so the Email's message is read alone.
          await country(d);
          await sleep(300);
          await read("country-picked");
          r.saveWithCountryOnly = await save(d);
          if (!r.saveWithCountryOnly.pressed) {
            await fill(d, "email", `${stamp}@example.test`);
            await sleep(300);
            await read("email-typed");
            r.save = await save(d);
          }
        } else {
          // Typed into and emptied again: the field ends as it was, empty.
          await fill(d, "email", "x");
          await fill(d, "email", "");
          await sleep(300);
          await read("email-typed-and-emptied");
          if (kase === "anonclear") {
            await country(d);
            await country(d, "");
          } else await country(d);
          await sleep(300);
          await read(
            kase === "anonclear"
              ? "country-picked-and-emptied"
              : "country-picked",
          );
          r.save = await save(d);
        }
      }
      const last = r.saveAfterGiven || r.save || {};
      if (last.window === "open" || last.disabled) {
        await read("after-last-save");
        r.left = await leave(d, "Close");
      }
      r.list = await readList();
      r.added = count(pub) - n0;
      r.stored = stored(pub).slice(-1);
      fact(key, r);
    };
    for (const surface of ["wizard", "workflow"]) {
      if (surface === "wizard")
        await signIn(page, C.au, { contextPath: C.path });
      else await signIn(page, C.mg, { contextPath: C.path });
      for (const kase of [
        "anon",
        "anonclear",
        "org",
        "orgclear",
        "full",
        "anonfirst",
      ]) {
        await step(`${surface}-${kase}`, async () => {
          if (surface === "wizard") await openWizard(W);
          else await openWorkflow(F);
          await snap(`${surface}-${kase}-list`);
          await runCase(surface, kase);
        });
      }
      if (surface === "wizard") {
        await step("wizard-left-unsaved", async () => {
          // The step screen left with the panel open and typed into, by going elsewhere.
          await openWizard(W);
          const n0 = count(W.pub);
          const d = await openAdd();
          await fill(d, "givenName-en", "Unsaved");
          const t0 = Date.now();
          await page.goto(cu(C.path, "/submissions"));
          await idle(page);
          await sleep(1500);
          const s = await snap("wizard-left-to-submissions");
          await openWizard(W);
          fact("wizard-left-unsaved", {
            browserDialogs: since(dialogs, t0),
            notices: s.notices,
            landed: s.url,
            added: count(W.pub) - n0,
            list: await readList(),
          });
        });
      }
    }
  };

  // ---------------------------------------------------------------- form
  parts.form = async () => {
    const S = await mkSub("s", { contributors: [ROBIN] });
    fact("seed", S);
    await signIn(page, C.mg, { contextPath: C.path });
    await step("open", async () => {
      await openWorkflow(S);
      await snap("list");
      fact("list", await readList());
      const d = await openAdd();
      const s = await snap("add-open");
      const open = await readForm(d);
      const out = {
        dialogText: flat(s.text && s.text.dialog, 3000),
        locales: open.locales,
        typeRadios: open.fields
          .filter((f) => /Contributor Type/.test(f.label || ""))
          .map((f) =>
            f.controls.map((c) => ({ label: c.label, checked: c.checked })),
          ),
      };
      for (const ty of ["Person", "Organization or group", "Anonymous"]) {
        await type(d, ty);
        await snap(`markers-${ty.split(" ")[0].toLowerCase()}`);
        out[ty] = summary(await readForm(d));
      }
      out.countryOptions = await d
        .locator('select[name="country"] option')
        .evaluateAll((o) => ({
          n: o.length,
          first: o.slice(0, 3).map((x) => x.text),
          hasCanada: o.some((x) => x.text === "Canada"),
        }));
      // The French copy of the name boxes, behind the "French" button.
      await type(d, "Person");
      const fr = d
        .locator(".pkpFormLocales button")
        .filter({ hasText: /French/ });
      if (await fr.count()) {
        await fr.first().click();
        await sleep(400);
        out.frenchBoxes = await d
          .locator('input[name$="-fr_CA"]')
          .evaluateAll((els) =>
            els.filter((e) => e.getClientRects().length).map((e) => e.name),
          );
        await snap("french-shown");
      }
      fact("open", out);
      // Person: the empty save.
      fact("person-empty-save", await save(d));
      await snap("person-empty-save");
      fact("person-empty-save-form", summary(await readForm(d)));
      await leave(d, "Close");
    });
    await step("person-minimal", async () => {
      // Given Name (English only), Email, Country, a role: no Family Name, no French name.
      const d = await openAdd();
      await fill(d, "givenName-en", "Minimal");
      await fill(d, "email", "minimal@example.test");
      await country(d);
      await tick(d);
      const r = await save(d);
      await snap("person-minimal");
      fact("person-minimal", {
        r,
        list: await readList(),
        stored: stored(S.pub).filter((l) => /minimal@/.test(l)),
      });
      if (r.window === "open") await leave(d);
    });
    await step("person-no-email", async () => {
      const d = await openAdd();
      await fill(d, "givenName-en", "Noemail");
      await country(d);
      await tick(d);
      const r = await save(d);
      await snap("person-no-email");
      fact("person-no-email", {
        r,
        form: r.window === "open" ? summary(await readForm(d)) : null,
      });
      if (r.window === "open") await leave(d);
    });
    await step("person-no-country", async () => {
      const d = await openAdd();
      await fill(d, "givenName-en", "Nocountry");
      await fill(d, "email", "nocountry@example.test");
      await tick(d);
      const r = await save(d);
      await snap("person-no-country");
      fact("person-no-country", {
        r,
        form: r.window === "open" ? summary(await readForm(d)) : null,
      });
      if (r.window === "open") await leave(d);
    });
    await step("person-bad-email", async () => {
      const d = await openAdd();
      await fill(d, "givenName-en", "Badmail");
      await fill(d, "email", "not-an-address");
      await country(d);
      await tick(d);
      const r = await save(d);
      const s = await snap("person-bad-email");
      fact("person-bad-email", {
        r,
        notices: s.notices,
        form: r.window === "open" ? summary(await readForm(d)) : null,
      });
      if (r.window === "open") await leave(d);
    });
    await step("org-empty", async () => {
      const d = await openAdd();
      await type(d, "Organization or group");
      const r = await save(d);
      await snap("org-empty-save");
      fact("org-empty-save", { r, form: summary(await readForm(d)) });
      await leave(d);
    });
    await step("org-no-email", async () => {
      const d = await openAdd();
      await type(d, "Organization or group");
      await fill(d, "organizationName-en", "Mailless Org");
      await country(d);
      await tick(d);
      const r = await save(d);
      await snap("org-no-email");
      fact("org-no-email", {
        r,
        form: r.window === "open" ? summary(await readForm(d)) : null,
        list: await readList(),
        stored: stored(S.pub).filter((l) => /Mailless/.test(l)),
      });
      if (r.window === "open") await leave(d);
    });
    await step("org-no-country", async () => {
      const d = await openAdd();
      await type(d, "Organization or group");
      await fill(d, "organizationName-en", "Countryless Org");
      await fill(d, "email", "countryless@example.test");
      await tick(d);
      const r = await save(d);
      await snap("org-no-country");
      fact("org-no-country", {
        r,
        form: r.window === "open" ? summary(await readForm(d)) : null,
      });
      if (r.window === "open") await leave(d);
    });
    await step("anon-role-only", async () => {
      const d = await openAdd();
      await type(d, "Anonymous");
      await tick(d);
      const r = await save(d);
      await snap("anon-role-only");
      fact("anon-role-only", {
        r,
        list: await readList(),
        stored: stored(S.pub).filter((l) => /ANONYMOUS/.test(l)),
      });
      if (r.window === "open") await leave(d);
    });
    await step("switch-keeps-typed", async () => {
      const d = await openAdd();
      await fill(d, "givenName-en", "Casey");
      await fill(d, "familyName-en", "Switcher");
      await type(d, "Organization or group");
      await fill(d, "organizationName-en", "Switch Org");
      await fill(d, "rorId", "u41i08a-not-a-ror-id");
      await type(d, "Person");
      await snap("switched-back-to-person");
      const backToPerson = pick(await readForm(d), /Given Name|Family Name/);
      await fill(d, "email", "casey@example.test");
      await country(d);
      await tick(d);
      const r = await save(d);
      const st = sql(
        app,
        `select a.contributor_type, s.setting_name, s.locale, s.setting_value from authors a join author_settings s on s.author_id = a.author_id where a.publication_id = ${S.pub} and a.email = 'casey@example.test' and coalesce(s.setting_value, '') <> '' order by 2, 3`,
      ).split("\n");
      const e = await openEdit("Casey Switcher");
      await type(e, "Organization or group");
      await snap("saved-person-switched-to-org");
      fact("switch-keeps-typed", {
        backToPerson,
        r,
        stored: st,
        editAsOrg: pick(await readForm(e), /Organization Name|ROR ID/),
      });
      await leave(e);
    });
    await step("a16", async () => {
      const d = await openEdit("Ada Author");
      const before = await readEdit(d);
      const r = await save(d);
      await snap("a16-save");
      fact("a16", {
        before,
        r,
        form: r.window === "open" ? summary(await readForm(d)) : null,
      });
      if (r.window === "open") await leave(d);
    });
    await step("wizard-markers", async () => {
      const W = await mkSub("wm", { submitted: false });
      await signIn(page, C.au, { contextPath: C.path });
      await openWizard(W);
      await snap("wizard-list");
      const d = await openAdd();
      const out = {};
      for (const ty of ["Person", "Organization or group", "Anonymous"]) {
        await type(d, ty);
        await snap(`wizard-markers-${ty.split(" ")[0].toLowerCase()}`);
        out[ty] = summary(await readForm(d));
      }
      await type(d, "Organization or group");
      await fill(d, "organizationName-en", "Wizard Mailless Org");
      await country(d);
      await tick(d);
      out.orgNoEmail = await save(d);
      out.list = await readList();
      fact("wizard-markers", out);
      if (out.orgNoEmail.window === "open") await leave(d);
      await signIn(page, C.mg, { contextPath: C.path });
    });
  };

  // ---------------------------------------------------------------- rule4
  parts.rule4 = async () => {
    const S = await mkSub("r", {
      contributors: [
        ROBIN,
        {
          givenName: "Third",
          familyName: "Person",
          email: "third@example.test",
          country: "CA",
        },
      ],
    });
    fact("seed", S);
    await signIn(page, C.mg, { contextPath: C.path });
    await openWorkflow(S);
    const preview = async (k) => {
      await panel()
        .getByRole("button", { name: "Preview", exact: true })
        .click();
      const p = page.getByRole("dialog", { name: "List of Contributors" });
      await p.waitFor({ timeout: T }).catch(() => {});
      await idle(page);
      await snap(`preview-${k}`);
      const rows = await p
        .locator("tr")
        .evaluateAll((trs) =>
          trs.map((tr) =>
            [...tr.querySelectorAll("th, td")]
              .map((c) => c.innerText.replace(/\s+/g, " ").trim())
              .join(" | "),
          ),
        );
      await p
        .getByRole("button", { name: "Close", exact: true })
        .first()
        .click()
        .catch(() => {});
      await sleep(700);
      return rows;
    };
    await step("edit-save", async () => {
      const previewBefore = await preview("before");
      const listBefore = await readList();
      const d = await openEdit("Robin Okafor");
      await snap("edit-open");
      const prefilled = await readEdit(d);
      const storedBefore = stored(S.pub);
      await country(d); // the seeded contributor has none (seed-facts)
      await fill(d, "givenName-en", "Robyn");
      const r = await save(d);
      await snap("edit-saved");
      const listAfter = await readList();
      const previewAfter = await preview("after");
      fact("edit-save", {
        prefilled,
        storedBefore,
        storedAfter: stored(S.pub),
        r,
        listBefore,
        listAfter,
        previewBefore,
        previewAfter,
      });
    });
    await step("edit-clear", async () => {
      // "Edit" with Family Name and the Homepage URL emptied: does the save send the empty boxes, and do they stay empty?
      await openWorkflow(S);
      const d0 = await openEdit("Third Person");
      await fill(d0, "url", "https://example.org/third");
      await country(d0);
      const r0 = await save(d0);
      const d = await openEdit("Third Person");
      const before = await readEdit(d);
      await fill(d, "familyName-en", "");
      await fill(d, "url", "");
      const r = await save(d);
      await snap("edit-clear-saved");
      const listSamePage = await readList();
      await openWorkflow(S);
      await snap("edit-clear-reloaded");
      const listAfterReload = await readList();
      const e = await openEdit("Third");
      fact("edit-clear", {
        r0,
        before,
        r,
        listSamePage,
        listAfterReload,
        reopened: {
          ...(await readEdit(e)),
          url: await e
            .locator('input[name="url"]')
            .inputValue()
            .catch(() => "(absent)"),
        },
        stored: stored(S.pub).filter((l) => /third@/.test(l)),
      });
      await leave(e);
    });
    for (const [k, opener, rowText] of [
      ["edit-close", "edit", "Robyn Okafor"],
      ["edit-escape", "edit", "Robyn Okafor"],
      ["add-close", "add", null],
      ["add-escape", "add", null],
    ]) {
      await step(k, async () => {
        await openWorkflow(S);
        const n0 = count(S.pub);
        const d = opener === "edit" ? await openEdit(rowText) : await openAdd();
        await fill(d, "givenName-en", "Discarded");
        await fill(d, "email", "discarded@example.test");
        await country(d);
        const left = await leave(d, k.endsWith("escape") ? "Escape" : "Close");
        const listSamePage = await readList();
        await openWorkflow(S);
        await snap(`${k}-reloaded`);
        const out = {
          left,
          listSamePage,
          listAfterReload: await readList(),
          added: count(S.pub) - n0,
        };
        if (opener === "edit") {
          const e = await openEdit("Okafor");
          out.reopened = await readEdit(e);
          await leave(e);
        }
        fact(k, out);
      });
    }
    await step("a24", async () => {
      await openWorkflow(S);
      const n0 = count(S.pub);
      const d = await openAdd();
      await fill(d, "givenName-en", "Lea");
      await fill(d, "familyName-en", "Refused");
      await fill(d, "email", "lea@example.test");
      await country(d);
      await tick(d);
      await addTyped(d, "Probe Institute");
      const rowEl = affField(d)
        .locator("tbody tr")
        .filter({ hasText: "Probe Institute" })
        .first();
      await rowEl
        .getByRole("button", { name: "Click to edit or delete" })
        .click();
      await page
        .getByRole("menuitem", { name: "Edit institution name", exact: true })
        .click();
      const boxes = affField(d).locator('input[name="name"]');
      await boxes.first().waitFor({ timeout: T });
      await boxes.first().fill("");
      await sleep(400);
      const r = await save(d);
      const s = await snap("a24-refused");
      const out = {
        r,
        notices: s.notices,
        form: summary(await readForm(d)),
        addedAfterRefusal: count(S.pub) - n0,
        listBehind: await readList(),
      };
      out.left = await leave(d);
      await openWorkflow(S);
      await snap("a24-reloaded");
      out.listAfterReload = await readList();
      out.added = count(S.pub) - n0;
      out.stored = stored(S.pub).filter((l) => /lea@/.test(l));
      fact("a24", out);
    });
  };

  // ---------------------------------------------------------------- api
  parts.api = async () => {
    const S = await mkSub("a", { contributors: [ROBIN] });
    const O = await mkSub("o"); // the organization whose edit without the type breaks its workflow
    fact("seed", { S, O });
    await signIn(page, C.mg, { contextPath: C.path });
    const slog = serverLog(app);
    const call = async (method, path, body) => {
      const from = slog.mark();
      const res = await apiAs(page, method, path, body);
      const text = await res.text().catch(() => "");
      let json = null;
      try {
        json = JSON.parse(text);
      } catch (e) {
        // not JSON
      }
      await sleep(300);
      return {
        status: res.status(),
        json,
        kind: res.status() >= 500 ? flat(text, 160) : undefined,
        serverLog: slog
          .since(from)
          .map((l) => flat(l.replace(/^\[[^\]]*\]\s*/, ""), 220))
          .slice(0, 6),
      };
    };
    const sum = (j) =>
      j && j.id
        ? {
            type: j.contributorType,
            givenName: j.givenName,
            familyName: j.familyName,
            organizationName: j.organizationName,
            email: j.email,
            country: j.country,
            url: j.url,
            biography: j.biography,
            affiliations: (j.affiliations || []).map((a) => a.name),
            creditRoles: (j.creditRoles || []).map(
              (c) => `${(c.role || "").replace(/^.*roles\//, "")}:${c.degree}`,
            ),
          }
        : j;
    const mk = (sub) => {
      const base = `submissions/${sub.id}/publications/${sub.pub}/contributors`;
      const get = async (id) => sum((await call("GET", `${base}/${id}`)).json);
      const rowOf = (id) => async () => {
        const items = ((await call("GET", base)).json.items || [])
          .slice()
          .sort((a, b) => a.seq - b.seq || a.id - b.id);
        return panel()
          .locator(".listPanel__item")
          .nth(
            Math.max(
              0,
              items.findIndex((c) => c.id === id),
            ),
          );
      };
      const edit = async (key, id, body) => {
        const answer = await call("PUT", `${base}/${id}`, body);
        const out = {
          sent: body,
          status: answer.status,
          answer:
            answer.status === 200
              ? sum(answer.json)
              : answer.json || answer.kind,
          serverLog: answer.serverLog.length ? answer.serverLog : undefined,
          get: await get(id),
          stored: stored(sub.pub).filter((l) => l.startsWith(`${id}|`)),
        };
        await openWorkflow(sub);
        const shown = await snap(`${key}-list`);
        const listed = await readList();
        out.list = listed.rows
          ? listed.rows
          : {
              error: listed.error,
              window: flat(shown.text && shown.text.dialog, 300),
              notices: shown.notices,
            };
        if (listed.rows) {
          const r = await rowOf(id)();
          if (await r.count()) {
            const d = await openEditAt(r);
            await snap(`${key}-edit`);
            out.edit = await readEdit(d);
            await leave(d);
          }
        } else {
          const ok = page
            .getByRole("dialog")
            .filter({ hasText: /^Error/ })
            .getByRole("button", { name: "OK", exact: true });
          if (await ok.count())
            await ok
              .first()
              .click()
              .catch(() => {});
        }
        fact(key, out);
        return out;
      };
      return { base, get, edit };
    };
    await openWorkflow(S);
    const X = mk(S);
    const items = (await call("GET", X.base)).json.items;
    const roles = items[0].contributorRoles.map((r) => r.id);
    const robin = items.find((c) => c.email === ROBIN.email).id;
    const fillPerson = async (id, label, extra = {}) =>
      call("PUT", `${X.base}/${id}`, {
        contributorType: "PERSON",
        givenName: { en: `${label}Given` },
        familyName: { en: `${label}Family` },
        email: `${label.toLowerCase()}@example.test`,
        country: "CA",
        url: `https://example.org/${label.toLowerCase()}`,
        biography: { en: `${label} biography` },
        affiliations: [{ authorId: id, name: { en: `${label} Institute` } }],
        contributorRoles: roles,
        ...extra,
      });
    const add = async (base, body) =>
      (await call("POST", base, { contributorRoles: roles, ...body })).json;
    const asRead = async (id) => (await call("GET", `${X.base}/${id}`)).json;

    // The form's own "Save": the keys it sends.
    await step("form-save", async () => {
      const d = await openEdit("Robin Okafor");
      await country(d);
      await addTyped(d, "Probe Institute");
      const r = await save(d);
      fact("form-save", { r, get: await X.get(robin) });
    });
    // Fields left out.
    await step("left-out", async () => {
      await X.edit("left-out-given-alone", robin, {
        contributorType: "PERSON",
        givenName: { en: "Kim" },
      });
      await fillPerson(robin, "Robin");
      await X.edit("left-out-resent-as-read", robin, {
        contributorType: "PERSON",
        givenName: { en: "Dana" },
        affiliations: (await asRead(robin)).affiliations,
      });
    });
    // An email sent empty.
    await step("email-empty", async () => {
      await fillPerson(robin, "Robin");
      await X.edit("email-empty-person", robin, {
        contributorType: "PERSON",
        email: "",
      });
      await X.edit("email-null-person", robin, {
        contributorType: "PERSON",
        email: null,
      });
      const o = await add(X.base, {
        contributorType: "ORGANIZATION",
        organizationName: { en: "Mail Org" },
        email: "mailorg@example.test",
        country: "CA",
        url: "https://example.org/mailorg",
        biography: { en: "Org biography" },
      });
      await X.edit("email-empty-org", o.id, {
        contributorType: "ORGANIZATION",
        email: "",
      });
    });
    // The contributor type left out, per type; sent empty.
    await step("type-left-out", async () => {
      await fillPerson(robin, "Robin");
      await X.edit("no-type-person-given", robin, {
        givenName: { en: "NoType" },
      });
      await X.edit("no-type-person-email", robin, {
        email: "newmail@example.test",
      });
      const n = await add(X.base, {
        contributorType: "ANONYMOUS",
        email: "anon@example.test",
        country: "CA",
      });
      await X.edit("no-type-anon-country", n.id, { country: "DE" });
      await fillPerson(robin, "Robin");
      await X.edit("type-null-person", robin, {
        contributorType: null,
        email: "kim@example.test",
      });
      await X.edit("type-empty-string-person", robin, {
        contributorType: "",
        email: "kim@example.test",
      });
    });
    await step("type-left-out-org", async () => {
      await openWorkflow(O);
      const Y = mk(O);
      const o = await add(Y.base, {
        contributorType: "ORGANIZATION",
        organizationName: { en: "Wipe Org" },
        email: "wipeorg@example.test",
        country: "CA",
        url: "https://example.org/wipeorg",
        biography: { en: "Org biography" },
        affiliations: [{ name: { en: "Org Institute" } }],
      });
      fact("org-added", sum(o));
      await Y.edit("type-null-org", o.id, {
        contributorType: null,
        email: "neworg@example.test",
      });
      await Y.edit("no-type-org-name", o.id, {
        organizationName: { en: "Renamed Org" },
      });
    });
    // A type no type has.
    await step("type-unknown", async () => {
      await openWorkflow(S);
      await fillPerson(robin, "Robin");
      await X.edit("type-lowercase-person", robin, {
        contributorType: "person",
        givenName: { en: "Lower" },
        affiliations: (await asRead(robin)).affiliations,
      });
    });
    // The record sent back as read; then adjusted.
    await step("as-read", async () => {
      await openWorkflow(S);
      await fillPerson(robin, "Robin");
      const rec = await asRead(robin);
      await X.edit("as-read-unchanged", robin, rec);
      const withIds = {
        ...rec,
        contributorRoles: (rec.contributorRoles || []).map((r) => r.id),
      };
      await X.edit("as-read-roles-as-ids", robin, withIds);
      const clean = Object.fromEntries(
        Object.entries(withIds).filter(([, v]) => v !== null),
      );
      await X.edit("as-read-roles-as-ids-nulls-out", robin, {
        ...clean,
        givenName: { ...(clean.givenName || {}), en: "Adjusted" },
      });
    });
    // A CRediT degree outside the three.
    await step("credit-degree", async () => {
      await openWorkflow(S);
      await fillPerson(robin, "Robin", {
        creditRoles: [
          { role: CREDIT("conceptualization"), degree: "SUPPORTING" },
          { role: CREDIT("data-curation"), degree: "SUPPORTING" },
          { role: CREDIT("software"), degree: "SUPPORTING" },
        ],
      });
      fact(
        "credit-before",
        stored(S.pub).filter((l) => l.startsWith(`${robin}|`)),
      );
      await X.edit("credit-lowercase", robin, {
        contributorType: "PERSON",
        givenName: { en: "Credit" },
        affiliations: (await asRead(robin)).affiliations,
        creditRoles: [
          { role: CREDIT("conceptualization"), degree: "LEAD" },
          { role: CREDIT("data-curation"), degree: "lead" },
          { role: CREDIT("formal-analysis"), degree: "LEAD" },
        ],
      });
      await X.edit("credit-control", robin, {
        contributorType: "PERSON",
        creditRoles: [
          { role: CREDIT("conceptualization"), degree: "EQUAL" },
          { role: CREDIT("data-curation"), degree: null },
        ],
      });
    });
    // With an API key, as a program outside the browser sends it.
    await step("api-key", async () => {
      const keyOf = async (user) => {
        await signIn(page, user, { contextPath: C.path });
        const { ProfilePage } = require("../../../pages/ProfilePage.js");
        const prof = new ProfilePage(page, C.path);
        await prof.goto("apiKey");
        await snap(`api-key-${user === C.mg ? "manager" : "author"}`);
        if (
          !(
            await prof
              .apiKeyBox()
              .inputValue()
              .catch(() => "")
          ).includes(".")
        )
          await prof.createApiKey();
        return prof.apiKeyBox().inputValue();
      };
      const curl = (method, url, token, body) => {
        const args = [
          "-s",
          "-o",
          "-",
          "-w",
          "\n%{http_code}",
          "-X",
          method,
          "-H",
          `Authorization: Bearer ${token}`,
          "-H",
          "Accept: application/json",
        ];
        if (body !== undefined)
          args.push(
            "-H",
            "Content-Type: application/json",
            "--data-binary",
            JSON.stringify(body),
          );
        args.push(url);
        const out = execFileSync("curl", args, {
          encoding: "utf8",
          timeout: 60_000,
        });
        const i = out.lastIndexOf("\n");
        let json = null;
        try {
          json = JSON.parse(out.slice(0, i));
        } catch {}
        return {
          status: Number(out.slice(i + 1)),
          body: json
            ? json.id
              ? sum(json)
              : json
            : flat(out.slice(0, i), 300),
        };
      };
      const url = `${app.baseURL}/index.php/${C.path}/api/v1/${X.base}/${robin}`;
      const mgKey = await keyOf(C.mg);
      const auKey = await keyOf(C.au);
      fact("api-key", {
        managerGet: curl("GET", url, mgKey),
        managerPut: curl("PUT", url, mgKey, {
          contributorType: "PERSON",
          givenName: { en: "Keyed" },
        }),
        authorPut: curl("PUT", url, auKey, {
          contributorType: "PERSON",
          givenName: { en: "AuthorKeyed" },
        }),
        noKeyPut: curl("PUT", url, "not-a-key", {
          contributorType: "PERSON",
          givenName: { en: "NoKey" },
        }),
        stored: stored(S.pub).filter((l) => l.startsWith(`${robin}|`)),
      });
      await signIn(page, C.mg, { contextPath: C.path });
    });
    fact("stored-end", stored(S.pub));
  };

  // ------------------------------------------------------------------ run
  try {
    for (const p of PARTS) {
      if (!parts[p]) continue;
      part = p;
      stepNo = 0;
      log(`part ${p}`);
      try {
        await parts[p]();
      } catch (e) {
        fact("PART ERROR", flat(e.stack || e.message, 900));
        await snap("part-error");
      }
    }
  } finally {
    record("facts-all", facts);
    await close();
  }
  if (RUN === "r1" && A === "ojs")
    note(
      'I08A: the contributor form\'s state after a type switch is read per field from `.pkpFormField` (label, `.pkpFormFieldLabel__required`, `.pkpFieldError`), the foot from `.pkpFormPage__footer`, and "Save" by its `disabled` (a click on a disabled Save hangs; use `click({trial: true})`).',
    );
});
