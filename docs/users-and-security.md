# Users and security

[← Back to the README](../README.md)

The hub controls real printers, so every page and API call needs a signed-in
user. Only the sign-in page and `/api/health` are open.

- **First run:** the hub prints a one-time **setup code** in its log
  (`*** First run: ... setup code XXXXX-XXXXX`; with Docker,
  `docker logs printer-guild 2>&1 | grep "setup code" | tail -n 1`). Open the hub, enter the code, and create
  the admin account. After that, the code is gone.
- **Settings → Users** (admins only) adds accounts with one of four roles, and
  each account's permissions can then be adjusted one by one:
  - **Admin**: everything, including printers and users.
  - **Operator**: approve requests and print them from the queue, control printers, manage
    files, rolls and the job log. Printing a file without an approved request, or reprinting,
    needs **Print without a request**, which only admins have by default.
  - **Member**: ask for prints, follow them and see the printers. Doesn't start or control prints.
  - **Viewer**: watch status, cameras and logs. Every change is refused.

  Permissions that differ from the base profile are marked, with a count on each group.
  When you save, the base profile becomes the one with the fewest differences; a tie
  keeps the current one. The permissions stay as you set them, but whoever becomes a
  Viewer can't be a partner or the buyer of a roll, and notifications the person never
  changed follow the new profile.
- **Account** (your name, top right): change your password, see the devices
  you're signed in on, and sign them out.
- Sessions last 30 days, or what is set under **Settings → General**. Untick *Keep me signed in*
  for a session that ends when the browser closes, or after 12 hours.
- Changing or resetting a password signs that user out everywhere else. That, and
  *Sign out other devices*, also ends their keys for desktop slicers: create new ones.
- A user with open debts, or with prints whose cost wasn't closed, can't be deleted or
  stop being a partner until that's settled. Deleting a user cancels their open requests.
  Deleting a user ends their sessions and live view at once.
- Eight wrong passwords lock that address out for 15 minutes. The username isn't
  locked, so nobody can keep someone else from signing in. Signing in to one account doesn't
  clear the mistakes made with another, and an IPv6 network (/64) counts as one address.
- **Forgot the admin password:** set the environment variable
  `HUB_RESET_PASSWORD=<username>` on the hub container and restart it. The log shows a new random password. Sign in, change
  it, then remove the variable.

Passwords are stored as scrypt hashes and sessions as SHA-256 hashes of their
tokens, in `data/auth.json`. The session cookie is HttpOnly and SameSite=Lax,
and changes from other sites are refused (Origin check). If you put the hub
behind an HTTPS reverse proxy, the cookie gets the Secure flag from
`X-Forwarded-Proto`. Set `TRUST_PROXY=true` on the hub container so failed
sign-ins are counted per real client address, or the number of proxies if there is
more than one (see [Installation](installation.md#https-and-remote-access)).

## Keep it on your network

Even with sign-in, keep the hub on your home network or reach it over a VPN
(WireGuard, Tailscale, …). Don't port-forward it to the internet: it can heat
and move your printers.

To report a security problem, see [SECURITY.md](../SECURITY.md).
