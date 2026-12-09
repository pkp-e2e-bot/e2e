// @ts-check
/**
 * @file playwright/pages/ReaderCommentsPages.js
 *
 * Reader comments & moderation — the OPS page objects (feature spec:
 * docs/specs/U14-reader-comments-and-moderation.md). A preprint server installs the
 * moderation half only: the "Comments" tab of the Website settings (Rule
 * 2), the editorial side menu's Content › Comments entry (Rule 3c) and the
 * Comments page with its tabs, row menu, comment panel and report panel
 * (Rules 10 to 16). The preprint's landing page carries no comments block
 * (the absence paragraph), which `PreprintLandingPage` reads.
 *
 * DOM facts the locators rely on (U14 claim checks K1, K3 and K4, all three
 * apps, 2026-09-16, `.reports/U14/screen-notes.md`; the OPS rows of
 * `.reports/U14/screen-locators.md`):
 * - Settings › Website is a Vue tab page: the top tab "Content" holds ONE
 *   side tab "Comments" whose form is the one carrying the checkbox
 *   "Enable Public Comments"; its "Save" is enabled with nothing changed.
 *   Pressing "Save" POSTs `contexts/{id}` (`enablePublicComments=…`),
 *   shows "Saving" for a beat and then RELOADS the whole page (a full
 *   navigation on the same address, "#publicComments" kept) landing on
 *   Appearance › Theme; "Saved" never shows (A5; patterns.md pitfall 14),
 *   so the save waits for the reload, never for a status.
 * - The side menu `navigation "Site Navigation"` is a PrimeVue panelmenu:
 *   every group's entries are in the DOM, the closed groups' regions
 *   `display:none`; a group header is `[role="button"][aria-controls]`
 *   (aria-label the group's name) and its entries `[role="treeitem"]`
 *   (aria-label the entry's name) inside the region it controls; only the
 *   open header carries `aria-expanded` (patterns.md pitfall 2). On a
 *   preprint server the "Content" group exists only while public
 *   comments are on and then holds "Comments" alone (Rule 3c), so
 *   `EditorialSideMenu.contentEntries()` reads `[]` with the setting off
 *   and `groupHeader('Content')` resolves to nothing.
 * - The Comments page (`management/settings/userComments`) keeps all four
 *   tab panels' tables in the DOM: every table read is scoped to
 *   `main [role="tabpanel"]:visible`. The table shows a "Loading" row
 *   after a tab press; the rows follow. The tab is written after "#"
 *   (`#all`, `#approved`, `#needsApproval`, `#reported`). Paging is
 *   `nav.pkpPagination` inside the panel: buttons "Go to Page N" (aria
 *   labels), "Go to Previous", and "Next" (no aria-label); the line
 *   "Showing 1 to 25 of 26" sits before it and is absent with one page.
 * - A closed Vue side panel leaves a hidden shell that keeps `main`
 *   out of the accessibility tree until the next navigation (patterns.md
 *   pitfall 4), so the page's own reads here are CSS and text locators,
 *   never `getByRole` on the table or the tabs; the panels, the confirm
 *   dialogs and the row menu (a headlessui menu portaled to the root)
 *   are read by role.
 * - The comment panel is the dialog headed "View comment details by"
 *   (no aria-label on a panel opened by address; the heading names it),
 *   the report panel "View report details by", stacked over it; while
 *   the report panel is on top the comment panel is hidden from the
 *   accessibility tree, so "over the comment panel" is read as two
 *   visible dialogs. The confirm dialogs are "Delete Comment" and
 *   "Delete Report" (exact) with "Delete" / "Cancel". The delete and
 *   approval requests travel as POST with `X-Http-Method-Override`
 *   (match on method !== GET); the refetch after a closing action is a
 *   GET `api/v1/comments?…`.
 * - The notice is `.app__notifications [role=status]` at the top right,
 *   its text and its "×" in one element (substring match, never exact).
 * - (tops14, 2026-12-09) The "Comment" cell is a `td` with `truncate`
 *   (white-space nowrap, overflow hidden, text-overflow ellipsis) and a
 *   25em cap: a long text is cut to one line with "…". The row's "…" is a
 *   button named "More Actions". Each panel's `h1` reads "View comment
 *   details by" / "View report details by" alone, with the writer or
 *   reporter in the `p` right after it (`h1 + p`) and, on the comment
 *   panel, the submission line in the element right before it. "Approve
 *   Comment" is the panel's one primary-filled button. The Website
 *   settings' save status words ("Saving", "Saved") are watched by a
 *   MutationObserver installed with `addInitScript`, so the read survives
 *   the reload the save triggers.
 */
const {expect} = require('@playwright/test');
const {BasePage} = require('../../../../shared/playwright/pages/BasePage.js');

const ENABLE_BOX = 'Enable Public Comments';
const T = 30_000;

/** The Comments page's tabs, their labels and the hash each writes. */
const TABS = {
    All: 'all',
    Approved: 'approved',
    'Hidden/Needs Approval': 'needsApproval',
    Reported: 'reported',
};

/** The two task sentences the moderators get (Side effects). */
const COMMENT_TASK = 'A comment has been submitted and is pending review by a moderator.';
const REPORT_TASK = 'A report was submitted for a comment and requires review by a moderator.';

/** The notices (Rules 13 to 15). */
const NOTICE = {
    updated: 'The comment has been updated successfully.',
    deleted: 'The comment has been deleted successfully.',
    reportDeleted: 'The report has been deleted successfully.',
};

/** The "Reports" table's empty text (Rule 15). */
const NO_REPORTS = 'No one has reported this comment yet';

/** The access-denied page's sentence (Actors; footnote m). */
const ACCESS_DENIED = 'The current role does not have access to this operation.';

/** Column headers as written (`textContent`; the theme's `text-transform` upper-cases `innerText`). */
async function headerTexts(locator) {
    return locator.evaluateAll((els) => els.map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()));
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Anchored, whitespace-tolerant match of a cell's or tab's whole text. */
function exact(text) {
    return new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`);
}

/**
 * The icon in the `span` before an ORCID link, told apart by its drawing
 * alone (footnote e): solid = the 24-unit svg's filled `#A6CE39` disc,
 * hollow = the 32-unit svg with `#7FAA26` rings.
 */
function orcidIcon(link) {
    const span = link.locator('xpath=preceding-sibling::span[1]');
    return {
        solid: span.locator('svg path[fill="#A6CE39"]'),
        hollow: span.locator('svg[viewBox="0 0 32 32"]').filter({has: link.page().locator('path[fill="#7FAA26"]')}),
    };
}

exports.TABS = TABS;
exports.COMMENT_TASK = COMMENT_TASK;
exports.REPORT_TASK = REPORT_TASK;
exports.NOTICE = NOTICE;
exports.NO_REPORTS = NO_REPORTS;
exports.ACCESS_DENIED = ACCESS_DENIED;
exports.ENABLE_BOX = ENABLE_BOX;

/** The notice at the top right holding `text` (the element also holds its "×"). */
function notice(page, text) {
    return page.locator('.app__notifications').getByText(text).first();
}
exports.notice = notice;

/**
 * Every dialog on screen (a Vue dialog or an alert dialog): the in-page
 * "asked" read beside the native `dialog` event (Rule 2a's unsaved tick).
 * The Tasks panel, a dialog, is its positive control.
 */
function openDialogs(page) {
    return page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible');
}
exports.openDialogs = openDialogs;

/** The sessionStorage key the status watcher writes to. */
const STATUS_KEY = 'u14StatusWords';
/** Pages that already carry the status watcher. */
const watched = new WeakSet();

/**
 * Install, once per page and before its next navigation, a
 * MutationObserver that records every text node reading "Saving" or
 * "Saved" into sessionStorage. The record survives the full reload the
 * Comments tab's "Save" triggers (Rule 2a), so a brief "Saving" and the
 * absence of "Saved" are read the same way, from the same record.
 *
 * @param {import('@playwright/test').Page} page
 */
async function watchStatusWords(page) {
    if (watched.has(page)) {
        return;
    }
    watched.add(page);
    await page.addInitScript((key) => {
        const words = ['Saving', 'Saved'];
        const note = (text) => {
            const value = (text || '').trim();
            if (!words.includes(value)) {
                return;
            }
            const seen = JSON.parse(sessionStorage.getItem(key) || '[]');
            seen.push(value);
            sessionStorage.setItem(key, JSON.stringify(seen));
        };
        const scan = (node) => {
            const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
            let text;
            while ((text = walker.nextNode())) {
                note(text.textContent);
            }
        };
        new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type === 'characterData') {
                    note(mutation.target.textContent);
                }
                for (const added of mutation.addedNodes) {
                    if (added.nodeType === Node.TEXT_NODE) {
                        note(added.textContent);
                    } else if (added.nodeType === Node.ELEMENT_NODE) {
                        scan(added);
                    }
                }
            }
        }).observe(document, {subtree: true, childList: true, characterData: true});
    }, STATUS_KEY);
}

/**
 * Settings › Website › the "Content" tab › the "Comments" side tab (Rule 2).
 */
exports.CommentsSettingsTab = class CommentsSettingsTab extends BasePage {
    /**
     * @param {import('@playwright/test').Page} page
     * @param {string} contextPath the preprint server's path
     */
    constructor(page, contextPath) {
        super(page);
        this.contextPath = contextPath;
    }

    url() {
        return this.contextUrl(this.contextPath, '/management/settings/website');
    }

    /** The top tab bar's "Content" tab and the Content panel's "Comments" side tab. */
    contentTab() {
        return this.page.getByRole('tab', {name: 'Content', exact: true});
    }

    commentsTab() {
        return this.page.getByRole('tab', {name: 'Comments', exact: true});
    }

    appearanceTab() {
        return this.page.getByRole('tab', {name: 'Appearance', exact: true});
    }

    /** The box "Enable Public Comments". */
    box() {
        return this.page.getByRole('checkbox', {name: ENABLE_BOX});
    }

    /** The form carrying the box. */
    form() {
        return this.page.locator('form').filter({has: this.box()});
    }

    saveButton() {
        return this.form().getByRole('button', {name: 'Save', exact: true});
    }

    /**
     * Open the Website settings by address and its Content › Comments side
     * tab; the status watcher is armed first (`watchStatusWords`).
     */
    async goto() {
        await watchStatusWords(this.page);
        await this.page.goto(this.url());
        await this.openCommentsTab();
    }

    /** From anywhere on the Website settings page: the "Content" tab, then "Comments". */
    async openCommentsTab() {
        await expect(this.contentTab()).toBeVisible({timeout: T});
        await this.contentTab().click();
        await expect(this.commentsTab()).toBeVisible({timeout: T});
        await this.commentsTab().click();
        await expect(this.box()).toBeVisible({timeout: T});
    }

    /** The selected top tab's name, as the tab strip reports it. */
    selectedTopTab() {
        return this.page.locator('[role="tab"][aria-selected="true"]').first();
    }

    /**
     * Press "Save" and wait for what follows (Rule 2a): the contexts POST
     * answers OK, and the whole page reloads (a full navigation) onto
     * Appearance › Theme. Returns the status words the page showed from
     * the press to the settled landing, in order (`words`), with
     * `sawSaving` and `sawSaved` read from them, one record for both (on
     * some saves "Saved" shows before the reload, A5). The caller reopens
     * the Content › Comments tab to read the box. Needs `goto()` first
     * (it arms the watcher).
     */
    async save() {
        expect(watched.has(this.page), 'the status watcher is armed (goto() first)').toBe(true);
        await this.page.evaluate((key) => sessionStorage.removeItem(key), STATUS_KEY);
        const saved = this.page.waitForResponse(
            (r) =>
                r.request().method() === 'POST' &&
                /\/api\/v1\/contexts\/\d+/.test(r.url()),
            {timeout: T}
        );
        const reloaded = this.page.waitForEvent('load', {timeout: T});
        await this.saveButton().click();
        const response = await saved;
        expect(response.ok(), `the Comments tab's save answered ${response.status()}`).toBe(true);
        await reloaded;
        // The reloaded page lands on Appearance › Theme; the box is off screen.
        await expect(this.appearanceTab()).toHaveAttribute('aria-selected', 'true', {timeout: T});
        await expect(this.page.getByRole('tab', {name: 'Theme', exact: true})).toHaveAttribute(
            'aria-selected',
            'true',
            {timeout: T}
        );
        await expect(this.box()).toBeHidden();
        const words = await this.page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) || '[]'), STATUS_KEY);
        return {words, sawSaving: words.includes('Saving'), sawSaved: words.includes('Saved')};
    }
};

/**
 * The editorial side menu (`navigation "Site Navigation"`): the "Content"
 * group and its entries (Rule 3c).
 */
exports.EditorialSideMenu = class EditorialSideMenu extends BasePage {
    /**
     * @param {import('@playwright/test').Page} page an editorial page
     */
    constructor(page) {
        super(page);
        this.nav = page.getByRole('navigation', {name: 'Site Navigation'});
    }

    /** A group's header by its name ("Content", "Settings", …). */
    groupHeader(name) {
        return this.nav.locator(`[role="button"][aria-controls][aria-label="${name}"]`);
    }

    /**
     * The entries of a group as their names, read from the region the
     * header controls whether or not the group is open (its region is
     * `display:none` while closed). `[]` when the group is absent, read
     * once the menu has drawn its first group: the menu's groups all come
     * in one pass when the page's app mounts, and before that every group
     * reads as absent (.reports/flake-s26/fixC/diagnosis.md).
     */
    async groupEntries(name) {
        await expect(this.nav.locator('[role="button"][aria-controls]').first()).toBeVisible({timeout: 30_000});
        const header = this.groupHeader(name);
        if ((await header.count()) === 0) {
            return [];
        }
        return header.first().evaluate((el) => {
            const region = document.getElementById(el.getAttribute('aria-controls') || '');
            if (!region) {
                return [];
            }
            return [...region.querySelectorAll('[role="treeitem"]')].map(
                (item) => item.getAttribute('aria-label') || (item.textContent || '').replace(/\s+/g, ' ').trim()
            );
        });
    }

    /** The "Content" group's entries; `[]` when the menu has no such group. */
    contentEntries() {
        return this.groupEntries('Content');
    }

    /** Open the "Content" group (a closed header carries no aria-expanded). */
    async openContentGroup() {
        const header = this.groupHeader('Content').first();
        await expect(header).toBeVisible({timeout: T});
        if ((await header.getAttribute('aria-expanded')) !== 'true') {
            await header.click();
        }
        await expect(header).toHaveAttribute('aria-expanded', 'true', {timeout: T});
    }

    /** The Content › Comments entry's link (visible once the group is open). */
    commentsEntry() {
        return this.nav.getByRole('link', {name: 'Comments', exact: true});
    }

    /** Open the "Content" group and press "Comments"; the caller asserts the landing. */
    async pressContentComments() {
        await this.openContentGroup();
        await expect(this.commentsEntry()).toBeVisible({timeout: T});
        await this.commentsEntry().click();
    }
};

/**
 * The Comments page (Rules 10 to 16): `management/settings/userComments`.
 */
exports.CommentsPage = class CommentsPage extends BasePage {
    /**
     * @param {import('@playwright/test').Page} page
     * @param {string} contextPath the preprint server's path
     */
    constructor(page, contextPath) {
        super(page);
        this.contextPath = contextPath;
        this.main = page.locator('main');
        this.heading = this.main.locator('h1', {hasText: exact('Comments')});
    }

    /** The page's address, optionally with a query (`?commentId=N`) or a hash. */
    url(suffix = '') {
        return this.contextUrl(this.contextPath, `/management/settings/userComments${suffix}`);
    }

    /** Open by address and wait for the table to settle. */
    async goto(suffix = '') {
        await this.page.goto(this.url(suffix));
        await this.expectOpen();
    }

    /** The page is up: heading "Comments", four tabs, the visible table settled. */
    async expectOpen() {
        await expect(this.heading).toBeVisible({timeout: T});
        await expect(this.tab('All')).toBeVisible({timeout: T});
        await this.tableSettled();
    }

    // ---------------------------------------------------------------------
    // Tabs (Rule 10a)
    // ---------------------------------------------------------------------

    /** A tab by its label (CSS: a closed panel's shell hides `main` from role reads). */
    tab(name) {
        return this.main.locator('[role="tab"]').filter({hasText: exact(name)});
    }

    /** Every tab label in the strip's order. */
    async tabLabels() {
        const labels = await this.main.locator('[role="tablist"] [role="tab"]').allInnerTexts();
        return labels.map((label) => label.trim());
    }

    /** The visible tab's panel (the other three keep their tables in the DOM). */
    panel() {
        return this.main.locator('[role="tabpanel"]:visible').first();
    }

    /**
     * Open the page by its address while public comments are off: the app
     * refuses it and lands on the access-denied page (Rule 2b). `suffix`
     * is the address variant ("/", "/x"; footnote s1).
     */
    async gotoRefused(suffix = '') {
        await this.page.goto(this.url(suffix));
        await this.expectRefused();
    }

    /**
     * The browser is on the access-denied page the setting's refusal
     * answers (`user.authorization.accessDenied`, "Access denied."), with
     * no page headed "Comments" (Rule 2b; a task pressed while off, Rule 16).
     */
    async expectRefused() {
        await expect(this.page).toHaveURL(/\/user\/authorizationDenied\?message=user\.authorization\.accessDenied/, {timeout: T});
        await expect(this.page.getByText('Access denied.')).toBeVisible();
        await expect(this.heading).toHaveCount(0);
    }

    /**
     * Press a tab and wait for its table: the page refetches the list
     * (bounded, a revisited tab may serve what it holds) and the "Loading"
     * row gives way to the rows or "No Items".
     */
    async openTab(name) {
        const fetched = this.page
            .waitForResponse((r) => r.request().method() === 'GET' && /\/api\/v1\/comments\?/.test(r.url()), {
                timeout: 5_000,
            })
            .catch(() => null);
        await this.tab(name).click();
        await expect(this.tab(name)).toHaveAttribute('aria-selected', 'true', {timeout: T});
        await fetched;
        await this.tableSettled();
    }

    async expectSelectedTab(name) {
        await expect(this.tab(name)).toHaveAttribute('aria-selected', 'true', {timeout: T});
    }

    /** The tab's hash is in the address (`#all`, `#approved`, `#needsApproval`, `#reported`). */
    async expectHash(name) {
        await expect(this.page).toHaveURL(new RegExp(`#${TABS[name]}$`), {timeout: T});
    }

    // ---------------------------------------------------------------------
    // The table (Fields, Rule 10)
    // ---------------------------------------------------------------------

    /** Wait until the visible table shows rows or "No Items", never "Loading". */
    async tableSettled() {
        const body = this.panel().locator('table tbody');
        await expect(body.locator('tr').first()).toBeVisible({timeout: T});
        await expect(body).not.toHaveText(/^\s*Loading\s*$/, {timeout: T});
    }

    /** The visible table's column headers, trimmed, in order (textContent: the theme upper-cases them). */
    async columns() {
        return headerTexts(this.panel().locator('table thead th'));
    }

    /** Every data row of the visible table (the "No Items" row included when empty). */
    rows() {
        return this.panel().locator('table tbody tr');
    }

    /** The row(s) whose "Comment" cell reads `text` (the full comment text). */
    row(text) {
        return this.rows().filter({has: this.page.locator('td', {hasText: exact(text)})});
    }

    /** A row's cells as trimmed texts: [submission, comment, user, status, actions]. */
    async cells(row) {
        const texts = await row.locator('td').allInnerTexts();
        return texts.map((text) => text.replace(/\s+/g, ' ').trim());
    }

    /** The "Comment" cell of a row (the second column). */
    commentCell(row) {
        return row.locator('td').nth(1);
    }

    /**
     * How a cell lays its text out (Fields: "cut to one line"): the
     * computed white-space, overflow and text-overflow, whether the text
     * is wider than the cell (`cut`), its height and its count of line
     * boxes. Read once the page's styles are in (patterns.md lesson 16).
     */
    async cellLayout(cell) {
        await this.stylesApplied();
        await expect(cell).toBeVisible({timeout: T});
        return cell.evaluate((el) => {
            const style = getComputedStyle(el);
            const range = document.createRange();
            range.selectNodeContents(el);
            const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
            return {
                whiteSpace: style.whiteSpace,
                overflow: style.overflowX,
                textOverflow: style.textOverflow,
                cut: el.scrollWidth > el.clientWidth,
                height: el.getBoundingClientRect().height,
                lines: tops.size,
            };
        });
    }

    /** The "Status" cell of a row (the fourth column). */
    status(row) {
        return row.locator('td').nth(3);
    }

    /** The "No Items" row of the visible table. */
    noItems() {
        return this.rows().filter({hasText: exact('No Items')});
    }

    /** The visible tab reads "No Items" alone. */
    async expectNoItems() {
        await expect(this.noItems()).toHaveCount(1, {timeout: T});
        await expect(this.rows()).toHaveCount(1);
    }

    /** The paging nav under the visible table. */
    pagination() {
        return this.panel().locator('nav.pkpPagination');
    }

    /** The "Go to Page N" button of the paging nav. */
    pageButton(n) {
        return this.pagination().locator(`button[aria-label="Go to Page ${n}"]`);
    }

    /** The "Showing X to Y of Z" line above the paging nav. */
    showingLine() {
        return this.panel().getByText(/^\s*Showing\s+\d+\s+to\s+\d+\s+of\s+\d+/);
    }

    /** Press a page link and wait for that page's fetch and the table. */
    async gotoPage(n) {
        const fetched = this.page.waitForResponse(
            (r) => r.request().method() === 'GET' && new RegExp(`/api/v1/comments\\?.*page=${n}(&|$)`).test(r.url()),
            {timeout: T}
        );
        await this.pageButton(n).click();
        await fetched;
        await this.tableSettled();
    }

    // ---------------------------------------------------------------------
    // The row menu (Rule 11)
    // ---------------------------------------------------------------------

    /** A row's "…" ("More Actions") button: the row's only button. */
    rowMenuButton(row) {
        return row.locator('button');
    }

    /** Open a row's menu; the items portal to the root. */
    async openRowMenu(row) {
        await this.rowMenuButton(row).click();
        await expect(this.page.getByRole('menuitem').first()).toBeVisible({timeout: T});
    }

    /** The open menu's items, trimmed. */
    async menuItems() {
        const items = await this.page.getByRole('menuitem').allInnerTexts();
        return items.map((item) => item.trim());
    }

    menuItem(name) {
        return this.page.getByRole('menuitem', {name, exact: true});
    }

    /** "…" › "View Comment" on a row: the comment panel opens. */
    async viewComment(row) {
        await this.openRowMenu(row);
        await this.menuItem('View Comment').click();
        await expect(this.commentPanel()).toBeVisible({timeout: T});
    }

    /** "…" › "Delete Comment" on a row: the confirm dialog opens. */
    async deleteCommentFromRow(row) {
        await this.openRowMenu(row);
        await this.menuItem('Delete Comment').click();
        await expect(this.confirmDialog('Delete Comment')).toBeVisible({timeout: T});
    }

    // ---------------------------------------------------------------------
    // The comment panel (Rules 12 to 14)
    // ---------------------------------------------------------------------

    /** The panel "View comment details by {writer}" (its heading names it). */
    commentPanel() {
        return this.page.getByRole('dialog', {name: /^View comment details by/});
    }

    /** The panel's heading and the writer's name under it. */
    panelHeading() {
        return this.commentPanel().getByRole('heading', {name: 'View comment details by', level: 1});
    }

    /** The submission line above the title (the table's "Submission" cell text). */
    panelSubmissionLine() {
        return this.commentPanel().locator('h1').locator('xpath=preceding-sibling::*').first();
    }

    /** The panel's title, "View comment details by" (the `h1`, the dialog's name). */
    panelTitle() {
        return this.commentPanel().locator('h1');
    }

    /** The writer's name that completes the title ("… by {writer}"): the line right after the `h1`. */
    panelWriter() {
        return this.commentPanel().locator('h1 + p');
    }

    /**
     * Whether `upper` sits wholly above `lower` on screen (its bottom at or
     * above the other's top), read once the styles are in (lesson 16).
     */
    async isAbove(upper, lower) {
        await this.stylesApplied();
        await expect(upper).toBeVisible({timeout: T});
        await expect(lower).toBeVisible({timeout: T});
        const a = await upper.boundingBox();
        const b = await lower.boundingBox();
        return Boolean(a && b && a.y + a.height <= b.y);
    }

    /** A button's computed background colour (the "highlighted" read, Rule 13). */
    async backgroundOf(button) {
        await this.stylesApplied();
        await expect(button).toBeVisible({timeout: T});
        return button.evaluate((el) => getComputedStyle(el).backgroundColor);
    }

    /**
     * The comment panel while the report panel is stacked on it: it is
     * out of the accessibility tree then, so it is read by CSS (screen
     * notes, tojs).
     */
    stackedCommentPanel() {
        return this.page.locator('[role="dialog"]:visible').filter({hasText: 'View comment details by'});
    }

    /** The "Reports" table inside the panel. */
    reportsTable() {
        return this.commentPanel().getByRole('table', {name: 'Reports'});
    }

    reportRows() {
        return this.reportsTable().locator('tbody tr');
    }

    /** The "Reports" table's column headers as written. */
    async reportColumns() {
        return headerTexts(this.reportsTable().locator('thead th'));
    }

    /** The report row whose "Reason" cell reads `note`. */
    reportRow(note) {
        return this.reportRows().filter({has: this.page.locator('td', {hasText: exact(note)})});
    }

    /** The "Reports" table's empty text. */
    noReports() {
        return this.commentPanel().getByText(NO_REPORTS);
    }

    /** The note on the right: "Approving this comment will…" or "This comment was approved on…". */
    approvalNote() {
        return this.commentPanel().getByText(/Approving this comment will make it visible|This comment was approved on/);
    }

    approveButton() {
        return this.commentPanel().getByRole('button', {name: 'Approve Comment', exact: true});
    }

    hideButton() {
        return this.commentPanel().getByRole('button', {name: 'Hide Comment', exact: true});
    }

    deleteButton() {
        return this.commentPanel().getByRole('button', {name: 'Delete Comment', exact: true});
    }

    closeButton() {
        return this.commentPanel().getByRole('button', {name: 'Close', exact: true});
    }

    /** The ORCID iD link inside the panel's preview. */
    orcidLink() {
        return this.commentPanel().locator('a[href^="https://orcid.org/"]');
    }

    /** The icon before the ORCID link: the solid (verified) one carries the filled green disc. */
    orcidSolidIcon() {
        return orcidIcon(this.orcidLink()).solid;
    }

    /**
     * The hollow (not verified) icon before the panel's ORCID link: the
     * 32-unit svg whose rings are `#7FAA26`; nothing else tells the two
     * icons apart (footnote e; screen notes, tops).
     */
    orcidHollowIcon() {
        return orcidIcon(this.orcidLink()).hollow;
    }

    /**
     * Press "Approve Comment" or "Hide Comment" (Rule 13): the approval
     * request answers OK, the panel closes and the table refetches. The
     * caller reads the notice and the rows.
     */
    async setApproval(button) {
        const saved = this.page.waitForResponse(
            (r) => r.request().method() !== 'GET' && /\/api\/v1\/comments\/\d+\/setApproval/.test(r.url()),
            {timeout: T}
        );
        const refetched = this.page.waitForResponse(
            (r) => r.request().method() === 'GET' && /\/api\/v1\/comments\?/.test(r.url()),
            {timeout: T}
        );
        await (button === 'Approve Comment' ? this.approveButton() : this.hideButton()).click();
        const response = await saved;
        expect(response.ok(), `${button} answered ${response.status()}`).toBe(true);
        await expect(this.commentPanel()).toBeHidden({timeout: T});
        await refetched;
        await this.tableSettled();
    }

    /**
     * Press the panel's "Close": the panel goes. The table refetches only when
     * something changed in the panel (a report deleted); pass `changed` then (Rule 12).
     */
    async closeCommentPanel({changed = false} = {}) {
        const refetched = changed
            ? this.page.waitForResponse(
                  (r) => r.request().method() === 'GET' && /\/api\/v1\/comments\?/.test(r.url()),
                  {timeout: T}
              )
            : null;
        await this.closeButton().click();
        await expect(this.commentPanel()).toBeHidden({timeout: T});
        await refetched;
        await this.tableSettled();
    }

    // ---------------------------------------------------------------------
    // Confirm dialogs and deletions (Rules 14, 15)
    // ---------------------------------------------------------------------

    /** "Delete Comment" / "Delete Report" (exact) with "Delete" and "Cancel". */
    confirmDialog(name) {
        return this.page.getByRole('dialog', {name, exact: true});
    }

    /**
     * Press "Delete" on the open confirm dialog for a comment: the delete
     * request answers OK, the dialog (and the panel, if open) close and the
     * table refetches.
     */
    async confirmDeleteComment() {
        const deleted = this.page.waitForResponse(
            (r) => r.request().method() !== 'GET' && /\/api\/v1\/comments\/\d+$/.test(r.url()),
            {timeout: T}
        );
        const refetched = this.page.waitForResponse(
            (r) => r.request().method() === 'GET' && /\/api\/v1\/comments\?/.test(r.url()),
            {timeout: T}
        );
        await this.confirmDialog('Delete Comment').getByRole('button', {name: 'Delete', exact: true}).click();
        const response = await deleted;
        expect(response.ok(), `Delete Comment answered ${response.status()}`).toBe(true);
        await expect(this.confirmDialog('Delete Comment')).toBeHidden({timeout: T});
        await expect(this.commentPanel()).toBeHidden({timeout: T});
        await refetched;
        await this.tableSettled();
    }

    /**
     * Press "Delete" on the open "Delete Report" dialog: the request
     * answers OK, the dialog (and the report panel, if open) close and the
     * "Reports" table refetches.
     */
    async confirmDeleteReport() {
        const deleted = this.page.waitForResponse(
            (r) => r.request().method() !== 'GET' && /\/api\/v1\/comments\/\d+\/reports\/\d+$/.test(r.url()),
            {timeout: T}
        );
        const refetched = this.page.waitForResponse(
            (r) => r.request().method() === 'GET' && /\/api\/v1\/comments\/\d+\/reports\?/.test(r.url()),
            {timeout: T}
        );
        await this.confirmDialog('Delete Report').getByRole('button', {name: 'Delete', exact: true}).click();
        const response = await deleted;
        expect(response.ok(), `Delete Report answered ${response.status()}`).toBe(true);
        await expect(this.confirmDialog('Delete Report')).toBeHidden({timeout: T});
        // Gone from the DOM, not merely hidden: while the closing report panel
        // is still registered as open, the next "Delete Report" from a row
        // closes "it" again instead of refetching the table (ci-triage flake
        // watch, 2026-09-17).
        await expect(this.reportPanel()).toHaveCount(0, {timeout: T});
        await refetched;
    }

    // ---------------------------------------------------------------------
    // The report panel (Rule 15)
    // ---------------------------------------------------------------------

    /** The panel "View report details by {reporter}", over the comment panel. */
    reportPanel() {
        return this.page.getByRole('dialog', {name: /^View report details by/});
    }

    /** Every visible dialog (two while the report panel is over the comment panel). */
    visibleDialogs() {
        return this.page.locator('[role="dialog"]:visible');
    }

    deleteReportButton() {
        return this.reportPanel().getByRole('button', {name: 'Delete Report', exact: true});
    }

    /** The report panel's title, "View report details by" (the `h1`). */
    reportPanelTitle() {
        return this.reportPanel().locator('h1');
    }

    /** The reporter's name that completes the title ("… by {reporter}"): the line right after the `h1`. */
    reportPanelReporter() {
        return this.reportPanel().locator('h1 + p');
    }

    /**
     * The ORCID iD link in "Report preview", after the reporter's name;
     * its `href` is the iD's address alone, the text adds
     * " (unauthenticated)" when the iD is not verified (probe tops14,
     * 2026-12-09).
     */
    reportOrcidLink() {
        return this.reportPanel().locator('a[href^="https://orcid.org/"]');
    }

    /** The solid (verified) icon before the report panel's ORCID link. */
    reportOrcidSolidIcon() {
        return orcidIcon(this.reportOrcidLink()).solid;
    }

    /** The hollow (not verified) icon before the report panel's ORCID link. */
    reportOrcidHollowIcon() {
        return orcidIcon(this.reportOrcidLink()).hollow;
    }

    /** A report row's "…" menu button (the row's only button). */
    reportMenuButton(row) {
        return row.locator('button');
    }

    async openReportMenu(row) {
        await this.reportMenuButton(row).click();
        await expect(this.page.getByRole('menuitem').first()).toBeVisible({timeout: T});
    }

    /** "…" › "View Report" on a report row: the report panel opens. */
    async viewReport(row) {
        await this.openReportMenu(row);
        await this.menuItem('View Report').click();
        await expect(this.reportPanel()).toBeVisible({timeout: T});
    }

    /**
     * Wait out the modal store's close window. The store keeps a closed side
     * modal's slot for 450 ms on a timer, and its `isSideModalOpened()` reads
     * the slot, not the open flag; a "Delete Report" confirmed from a row
     * inside that window takes the "close the report panel" branch and never
     * refetches the table, which keeps the deleted row (red in every local
     * full run of 2026-09-17, green alone, on CI and under tracing). A page
     * timer set now with a longer delay is due after the app's, so it fires
     * after it whatever the load; no hand can be this fast.
     */
    async pastSideModalCloseWindow() {
        await this.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
    }

    /** "…" › "Delete Report" on a report row: the confirm dialog opens. */
    async deleteReportFromRow(row) {
        await this.pastSideModalCloseWindow();
        await this.openReportMenu(row);
        await this.menuItem('Delete Report').click();
        await expect(this.confirmDialog('Delete Report')).toBeVisible({timeout: T});
    }

    /** Press the report panel's "Close": the panel goes; the comment panel stays. */
    async closeReportPanel() {
        await this.reportPanel().getByRole('button', {name: 'Close', exact: true}).click();
        await expect(this.reportPanel()).toBeHidden({timeout: T});
    }

    // ---------------------------------------------------------------------
    // The "Error" dialog (Rule 12)
    // ---------------------------------------------------------------------

    errorDialog() {
        return this.page.getByRole('dialog', {name: 'Error', exact: true});
    }
};

/**
 * The notice the site-level address answers the Site Administrator
 * (`user.authorization.noContext` in the server's own locale; OJS words
 * it "No journal was found that matched your request.", footnote s6).
 */
const NO_CONTEXT = 'No server in context!';
exports.NO_CONTEXT = NO_CONTEXT;

/**
 * The Comments page's address at the site, with no preprint server
 * (`/index.php/index/management/settings/userComments`; Actors row 6,
 * footnote s6). Signed out it lands on the site's Login page with the
 * address as `source`; as the Site Administrator on the access-denied
 * page `user.authorization.noContext` (probe tops, 2026-11-11).
 */
exports.SiteCommentsAddress = class SiteCommentsAddress extends BasePage {
    url() {
        return this.contextUrl('index', '/management/settings/userComments');
    }

    async goto() {
        await this.page.goto(this.url());
    }

    /** The Login page, the address as its `source`, no access-denied text. */
    async expectLogin() {
        await expect(this.page).toHaveURL(/\/index\.php\/index\/(en\/)?login\?source=.*userComments/, {timeout: T});
        await expect(this.page.locator('form#login')).toBeVisible();
        await expect(this.page.getByText(NO_CONTEXT)).toHaveCount(0);
    }

    /** The no-context notice on the access-denied page, and no page headed "Comments". */
    async expectNoContext() {
        await expect(this.page).toHaveURL(/\/user\/authorizationDenied\?message=user\.authorization\.noContext/, {timeout: T});
        // The reader-facing error page has no `main` landmark: read the body.
        await expect(this.page.getByText(NO_CONTEXT)).toBeVisible();
        await expect(this.page.locator('h1', {hasText: exact('Comments')})).toHaveCount(0);
    }
};

/**
 * The preprint's landing page (`preprint/view/{id}`): what a preprint
 * server's landing page does NOT carry (the absence paragraph), read
 * beside the page's own content as the control. The OPS frontend keeps
 * a `main` landmark (an `article` with the title as its level-1 heading
 * and "Authors", "Abstract", "Posted", "Versions" as level-2 headings);
 * the header's user menu is `#navigationUserWrapper` (K1's OPS landing
 * snapshots, `.reports/U14/ccK1/on-anon-landing-ops.json`).
 */
exports.PreprintLandingPage = class PreprintLandingPage extends BasePage {
    /**
     * @param {import('@playwright/test').Page} page
     * @param {string} contextPath the preprint server's path (a scratch server is single-locale: bare address)
     */
    constructor(page, contextPath) {
        super(page);
        this.contextPath = contextPath;
    }

    url(submissionId) {
        return this.contextUrl(this.contextPath, `/preprint/view/${submissionId}`);
    }

    async goto(submissionId, title) {
        await this.page.goto(this.url(submissionId));
        await expect(this.page.getByRole('heading', {name: title, level: 1})).toBeVisible({timeout: T});
    }

    /** The main block's heading (OJS: "Comments on this publication"). */
    mainBlockHeading() {
        return this.page.getByText('Comments on this publication');
    }

    /** The main block's region (OJS: `#public-comments`). */
    mainBlock() {
        return this.page.locator('#public-comments');
    }

    /** The sidebar block's heading (OJS: a heading reading "Comments"). */
    sidebarBlockHeading() {
        return this.page.locator('h2, h3, h4').filter({hasText: exact('Comments')});
    }

    /** "All Comments (n)" (OJS: the sidebar link). */
    allCommentsLink() {
        return this.page.getByText(/All Comments \(\d+\)/);
    }

    /** "Sign in to leave a comment" (OJS: the button in both blocks, signed out). */
    loginToComment() {
        return this.page.getByText('Sign in to leave a comment');
    }

    /** The comment box (OJS: a textbox with the placeholder as its name). */
    commentBox() {
        return this.page.getByRole('textbox', {
            name: 'What do you think about this publication? Type your comments here.',
        });
    }

    submitButton() {
        return this.page.getByRole('button', {name: 'Submit', exact: true});
    }

    /** A comment's body (OJS: `[class*="messageBody"]` inside the block). */
    commentBodies() {
        return this.page.locator('[class*="messageBody"]');
    }

    /** One of the page's own level-2 headings ("Abstract", "Posted", …): the absence read's positive control. */
    sectionHeading(name) {
        return this.page.getByRole('heading', {name, level: 2});
    }

    /**
     * The page's whole text, whitespace collapsed (the "exactly as before"
     * read): the body, so the header's signed-in / signed-out state and
     * the article are read in one string.
     */
    async mainText() {
        const text = await this.page.locator('body').innerText();
        return text.replace(/\s+/g, ' ').trim();
    }

    /** The signed-in name in the reader-facing header (the user menu's toggle). */
    signedInName(username) {
        return this.page.locator('#navigationUserWrapper').getByRole('button', {name: new RegExp(`^\\s*${escapeRegExp(username)}`)});
    }

    /** The header's "Login" link (signed out). */
    loginLink() {
        return this.page.locator('#navigationUserWrapper').getByRole('link', {name: 'Login', exact: true});
    }
};
