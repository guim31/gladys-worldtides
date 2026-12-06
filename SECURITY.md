# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **The WorldTides API key** (a `secret` field of the configuration, stored by Gladys). It is sent
  only to `www.worldtides.info`, in the query string of the HTTPS requests as the API documents,
  and is never logged nor written to `/data` (only a 16-character prefix of its SHA-256, to know
  when it changes). Error messages carry the host, never the URL.
- **Stored in `/data`** (`/data/worldtides.json`, `/data/worldtides-tick.json`): the high and low
  tides of the followed places with their coordinates and datum, the last answer of the account
  endpoint (credits left), and the time of the last scene-trigger check.
- **The house coordinates** are read from Gladys (manifest `location: true`) only when no place is
  configured; they are then sent to WorldTides as the place to predict, like any configured place,
  and never logged.
- **Network**: HTTPS GET requests to one service only, `www.worldtides.info` (tide predictions and
  account). Nothing listens on the network.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the WorldTides service.
