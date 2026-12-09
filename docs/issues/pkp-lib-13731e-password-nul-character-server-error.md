# A password holding a pasted NUL character makes Register and Profile › Password fail with a server error

- **Severity** low; medium on sites that run the OpenID plugin release the Plugin Gallery offers (5.1.0.0 for 3.5, 4.1.0.0 for 3.4)
- **Effort** small
- **Kind** defect
- **Crash** server
- **Affects**
  - main: OJS, OMP, OPS
  - 3.5: OJS, OMP, OPS
  - 3.4: OJS, OMP, OPS (code)
  - 3.3: OJS, OMP, OPS (code; on PHP 8)
- **Introduced** not traced; present since at least [e0350baf09](https://github.com/pkp/pkp-lib/commit/e0350baf092c8cfe655337cf7c66f7a8b789b743) (2015-10-01)
- **Upstream** pkp/pkp-lib#13731 (open), this report's origin; PR pkp/pkp-lib#13732 (open, `stable-3_3_0` only; it drops the character before hashing but not before the password check, so Profile › Password still fails: Proposed fix); pkp/pkp-lib#11818 (closed with a fix in the OpenID plugin, covering only that plugin's generated password; the fixed releases are on GitHub, not yet in the Plugin Gallery)
- **Tracked in** [docs/tracking/pkp-lib-triage.md](https://github.com/pkp/e2e/blob/main/docs/tracking/pkp-lib-triage.md), row `#13731e`
- **Checked** 2026-12-08, each branch's tip (the commits in Evidence)
- **Model** claude-opus-5-5

## Summary

When a person registers, or changes their password under Profile ›
Password, with a password that holds a NUL character, the server
fails. The Register page goes blank and no account is made. On the
Password tab nothing is shown, "Save" stays disabled, and the password
is unchanged. Any other password is taken, or refused with a message.

No key types the character, so a person meets this only by pasting a
text that holds one, and gets through with another password.

Sites that run the OpenID plugin release the Plugin Gallery offers
meet it without any paste. That release gives each account it creates
a password of random bytes, so about one new OpenID account in sixteen
ends in the same blank page. The plugin's fixed releases are on GitHub
but not yet in the Gallery.

## Impact

- **Lost**: no data; the person loses the registration or the change,
  and no message says why.
- **Who**: on screen, anyone who pastes such a text into the Register
  page or Profile › Password. Read in the code, not driven: the other
  forms that set a typed password (the emailed reset link, the change
  asked for at sign-in, accepting an invitation, a manager's Add User
  and Edit User), and on an OpenID site, a person finishing a new
  account in the plugin's own form after signing in at the provider.
- **Way round**: another password. On an OpenID site the person can
  send the plugin's form again, which draws new bytes, but nothing
  tells them to; the administrator can upload the plugin's fixed
  release from GitHub by hand.

Low on other sites: the character arrives only in a pasted text.
Medium on the OpenID sites: creating an account, a core task, fails for some new
users, and only a retry nobody suggests, or a plugin update by hand,
gets round it.

## Steps to reproduce

Preconditions:

- The default dataset, OJS `main` (the same on OMP and OPS, and on
  3.5).
- Chrome or Chromium, with its developer console.

Registering (signed out):

1. Open the journal's Register page,
   `/index.php/publicknowledge/user/register`.
2. Fill "Given Name" `U1208j`, "Family Name" `Nul`, "Affiliation"
   `PKP`, "Country" Canada, "Email" `u1208jnul@mail.test` and
   "Username" `u1208jnul`.
3. Put `abc`, a NUL character and `defgh` into "Password" and "Repeat
   password". No key types the NUL, so in the developer console run
   `document.querySelectorAll('input[name=password], input[name=password2]').forEach((b) => { b.value = 'abc' + String.fromCharCode(0) + 'defgh'; })`.
   Check that `document.querySelector('input[name=password]').value.length`
   reads `9`.
4. Tick "Yes, I agree to have my data collected and stored according to
   the privacy statement." and press "Register".

Changing a password:

5. Sign in as `dbarnes` and open the user menu › "Edit Profile" ›
   "Password".
6. Type `dbarnesdbarnes` into "Current password", put the same text
   into "New password" and "Repeat new password" with the same console
   line, and check the length the same way.
7. Press "Save".

Pasting a text that holds the character into the boxes, instead of the
console line, gives the same result in Chromium.

**Expected**: each form either takes the password or refuses it with a
message beside the box, as it refuses one that is too short ("The
password must be at least 6 characters."). A password it takes signs
in when given again.

**Observed**: step 4 shows a blank page (HTTP 500) and makes no
account. Step 7's save answers HTTP 500: the tab shows no message,
"Save" stays disabled, and `dbarnes` still signs in with
`dbarnesdbarnes`. Both write to the server log (PHP 8.3; PHP 8.2 words
it the same):

```
PHP Fatal error:  Uncaught ValueError: Bcrypt password must not contain null character in …/lib/pkp/classes/security/Validation.php:273
```

Signing in with the same text fails without a server error: "Invalid
username/email or password. Please try again."

## Cause

`Validation::encryptCredentials()`
([lib/pkp/classes/security/Validation.php line 273](https://github.com/pkp/pkp-lib/blob/35856bd380/classes/security/Validation.php#L273)
on main) hands the plaintext straight to
`password_hash($password, PASSWORD_BCRYPT, ['cost' => 12])`. On PHP 8,
`password_hash()` throws a `ValueError` for a bcrypt password that
holds a NUL byte; on PHP 7, where 3.3 also runs, it did not throw.

Nothing before it stops a NUL in the middle of the password.
`PKPRequest::getUserVars()` runs PHP's `trim()` on every value, whose
default list holds `"\0"`, so a NUL at either end is already dropped;
that is why the Steps put it in the middle. `FormValidatorPassword`
checks only that the password is there, that the repeat matches, its
length and, when that setting is on, the compromised list. So the
error leaves the form's `execute()` uncaught.

The password check, `password_verify()`, reads a password only up to
its first NUL. That is why the hash alone cannot be fixed: a hash of
the text without the NUL never matches the text with it.

The callers of `encryptCredentials()`, and what each hands it:

- The Register page, `RegistrationForm::execute()`: the typed
  password; walked.
- Profile › Password, `ChangePasswordForm::execute()`: the typed
  password; walked.
- The emailed reset link, `ResetPasswordForm::execute()`, and the
  change asked for at sign-in, `LoginChangePasswordForm::execute()`:
  the typed password; code.
- Users & Roles › Add User and Edit User, `UserDetailsForm::execute()`:
  the typed password; code.
- Accepting an invitation as a new user, `UserRoleAssignmentInvite`
  line 284: the password in the API request's JSON body; code.
- The installer's administrator password, `PKPInstall`: the typed
  password; code.
- The rehash at sign-in and when other devices are signed out:
  `Validation::verifyPassword()` line 96,
  `PKPUserProvider::rehashPasswordIfRequired()` line 162 and
  `PKPSessionGuard::rehashUserPasswordForDeviceLogout()` line 349
  hash the password just checked; code.
- The Users XML import, `UserXmlPKPUserFilter` lines 486 and 493: a
  plain password read from the file, which XML 1.0 cannot make hold a
  NUL, or a generated one; code.
- `CreateReviewerForm::execute()` line 158: a password from
  `Validation::generatePassword()`, letters and digits only; code.
- Plugins: the OpenID plugin release the Plugin Gallery offers
  (5.1.0.0 for 3.5, 4.1.0.0 for 3.4) gives each account it creates the
  password `openssl_random_pseudo_bytes(16)`, which holds a NUL byte
  in 1 − (255/256)^16 ≈ 6% of cases. The plugin's form then ends in a
  page failure (HTTP 500) with no account; code, not installed. Its
  branches use `base64_encode(random_bytes(16))` since
  `pkp/pkp-lib#11818`.

## Proposed fix

One shared place covers every caller, which is why this is small even
though the open PR is not enough. Drop the NUL bytes of a plaintext
password wherever it meets bcrypt: when `encryptCredentials()` hashes
it, and when `verifyPassword()` and
`PKPUserProvider::validateCredentials()` check it
([fix.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/password-nul-character-server-error/fix.diff)):

```diff
 // lib/pkp/classes/security/Validation.php
-        return password_verify($password, $hash);
+        return password_verify(self::withoutNulBytes((string) $password), $hash);
+    }
+
+    /**
+     * Drop the NUL bytes of a plaintext password before it meets bcrypt.
+     */
+    public static function withoutNulBytes(string $password): string
+    {
+        return str_replace("\0", '', $password);
     }
…
-            return password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
+            return password_hash(self::withoutNulBytes((string) $password), PASSWORD_BCRYPT, ['cost' => 12]);

 // lib/pkp/classes/core/PKPUserProvider.php
-        return $this->hasher->check($plain, $user->getAuthPassword());
+        return $this->hasher->check(Validation::withoutNulBytes($plain), $user->getAuthPassword());
```

The hash and both checks then see the same string, so a password with
a NUL signs in when given again, with or without the NUL. That carries
on what `trim()` already does to a NUL at either end of the password.

Tried on main, on OJS, OMP and OPS. With the fix, step 4 reaches
"Registration complete", and the new account signs in with the text
and with `abcdefgh`. Step 7 shows "Your changes have been saved." and
the new password signs in. These came out the same with the fix in
and out:

- an ordinary password registers and signs in;
- a three-character one is refused with the length message;
- an ordinary password change saves and signs in;
- a dataset user signs in.

The open PR pkp/pkp-lib#13732 changes only `encryptCredentials()`. Its
hunk for this fault, moved from `stable-3_3_0` onto main, was tried
first, and it does not give the Expected result:

- Registration makes the account, but the sign-in that follows it
  fails. The person lands on an empty Register page, signed out, with
  no message, and the same text then fails to sign in.
- Profile › Password still answers HTTP 500, now with
  `InvalidArgumentException: The given password does not match the current password.`
  `ChangePasswordForm::execute()` calls `Auth::logoutOtherDevices()`,
  and `PKPSessionGuard::rehashUserPasswordForDeviceLogout()` checks the
  text with its NUL against the new hash, finds no match and throws
  (line 345).

**Alternatives**:

- Refuse a password that holds a NUL, with a message. It keeps the
  rare older hashes below working, but the rule would sit in five
  validators (`FormValidatorPassword`, `LoginChangePasswordForm`,
  `UserDetailsForm`, `InstallForm`, the invitation payload's rules),
  it needs a new message, and a plugin that hashes raw bytes would
  still crash. It is the team's call whether a password with and
  without the NUL should count as the same password.
- Strip NUL from all form input in `PKPRequest::getUserVars()`. That
  covers the legacy forms and sign-in, but not the invitation's JSON
  body nor plugin callers, and it changes every field of every form.
- Catch the `ValueError` in each form: a workaround at each caller.

**What goes with it**:

- A unit test in `lib/pkp/tests/classes/security/`: the hash from
  `encryptCredentials('u', "abc\0defgh")` passes `verifyPassword()` for
  `"abc\0defgh"` and for `"abcdefgh"`, and an ordinary password hashes
  and checks as before.
- Older hashes: a site on PHP 8 holds no hash of a password with a
  NUL, since hashing one threw. A 3.3 site that ran on PHP 7 may hold
  one, made from the part before the NUL; after the fix the stripped
  text no longer matches it, and that person must reset their
  password. To keep them signing in, the two checks can also accept
  `password_verify()` of the raw text when the stripped one fails.
- Backport: the diff applies to `stable-3_5_0` as written. 3.4 and 3.3
  have no `PKPUserProvider` (sign-in goes through
  `Validation::verifyPassword()`), so the `Validation` part alone
  covers them (`Validation.inc.php` on 3.3).
- OpenID sites stay exposed until the Plugin Gallery offers the
  plugin's fixed releases or the core fix ships.

Small: a few lines in one shared pkp-lib class and one call site, and
a unit test.

## Evidence

- Kept script:
  [shared/playwright/checks/issues/password-nul-character-server-error/walk.js](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/password-nul-character-server-error/walk.js),
  run with `node bin/probe.js all <script>` (`PKP_E2E_LINE=stable-3_5_0`
  in front for 3.5). It takes steps 1 to 7 on an install freshly reset
  to PKP's default dataset and records each answer, the screen and the
  server log; after a registration or change that went through it signs
  in with the text, with `abcdefgh` and with the old password.
  `PROBE_INPUT=console` sets the boxes as the Steps' console line does;
  by default it pastes (Chromium's clipboard, then Ctrl+V).
  `PROBE_MODE=nb` takes only the ordinary-password checks listed under
  Proposed fix.
- Walked: the console route on `main`, OJS, OMP and OPS; the paste
  route on `main` and `stable-3_5_0`, OJS, OMP and OPS, and in the fix
  trial. Both routes put the same nine code points in the box (97, 98,
  99, 0, 100 … 104) and gave the same Observed. PostgreSQL, PHP 8.3,
  Chromium. DevTools' `copy()` and paste in Firefox and Safari were not
  tried.
- Fix trial on `main`, OJS, OMP and OPS: `fix.diff` applied, the script
  and its `PROBE_MODE=nb` run, then reverted and `PROBE_MODE=nb` run
  again. The PR's hunk is
  [fix-pr13732.diff](https://github.com/pkp/e2e/blob/main/shared/playwright/checks/issues/password-nul-character-server-error/fix-pr13732.diff),
  tried the same way before it. The unit test was not written or run.
- Tips: `main` OJS c7f0f52e80, OMP adc1dc6a7, OPS 27c52bbb45 (each
  `lib/pkp` 35856bd380); `stable-3_5_0` OJS e7a46dfeba, OMP 9728fe15e,
  OPS d32fe2c0b1 (`lib/pkp` ce61febf00); 3.4 and 3.3 read at `lib/pkp`
  `origin/stable-3_4_0` c0bff44f51 and `origin/stable-3_3_0`
  1b0700cb7f (apps `upstream/stable-3_4_0` 792fe5d38b,
  `upstream/stable-3_3_0` 51f4b53f37).
- 3.5 code read: `Validation.php` lines 264 and 101,
  `PKPUserProvider.php` line 148.
- 3.4 code read: `Validation.php` line 309 (`password_hash()` without a
  cost) and line 115; no `PKPUserProvider.php`;
  `RegistrationForm::execute()` line 249; `composer.json` targets
  PHP 8.0.2.
- 3.3 code read: `Validation.inc.php` lines 279 and 102;
  `RegistrationForm.inc.php` line 253; `composer.json` targets
  PHP 7.3.
- Introduced: `git blame` on main's line 273 gives 8d8a37010b
  (2025, `pkp/pkp-lib#11933`, which only added the cost). `git log -S`
  finds the call in e0350baf09 (`pkp/pkp-lib#781`, Alec Smecher,
  asmecher), which hashed with `password_hash()` years before PHP 8
  made it throw. No PKP change made the line wrong.
- OpenID plugin, read on GitHub, not installed or walked:
  `forms/OpenIDStep2Form.php` at tags `v5_1_0-0` (line 352) and
  `v4_1_0-0` uses `openssl_random_pseudo_bytes(16)`;
  `handler/OpenIDHandler.php::registerOrConnect()` runs the form's
  `execute()` with nothing to catch the error. `pkp/openid` 622c7a1a4a
  (`stable-3_5_0`, 2025-10-21, for `pkp/pkp-lib#11818`) and tags
  `v5_1_1-0` (3.5), `v5_2_0-0`, `v4_2_0-0` (3.4) and `v3_5_0-0` (3.3),
  released on GitHub on 2026-12-07 and 2026-12-08, use
  `base64_encode(random_bytes(16))`. pkp/plugin-gallery `plugins.xml`
  on `main` (88d65b32da) still lists 5.1.0.0 and 4.1.0.0 as the newest
  for 3.5 and 3.4. A comment on `pkp/pkp-lib#11818` (2026-07-29)
  reports the error with 5.1.0.0 on 3.5.0-3. The medium half of the
  severity rests on this code read alone.
- Unverified: the reset, forced-change, invitation, Add or Edit User,
  installer, rehash and import paths are read in the code only. That
  PHP 7's bcrypt hashed the part before a NUL ("Older hashes" under
  Proposed fix) is not checked: no PHP 7 runs on this machine. MySQL
  was not checked, but the fault is in PHP and not in the database.
