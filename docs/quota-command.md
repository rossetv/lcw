# Billing and external quota

On a Claude subscription LCW counts the week's usage. On an API key it estimates dollars and stops at 75% of a weekly cap: $4,000, until you say "my weekly cap is $5,000".

Only if `ANTHROPIC_BASE_URL` points at a proxy backed by a subscription do you need the rest of this page: a small program of yours, the reader, can tell LCW the real weekly figure.

<p align="center">
  <img src="pictures/quota.svg" width="830" alt="About every five minutes LCW runs your reader, which asks your provider for the week's usage and prints it as JSON. Below your mark, work goes on. At your mark, or with no reading, new work waits for the next good one.">
</p>

## Set it up

Put the reader on your `PATH`, then ask Claude to run one of these (`lcw` is Claude's command, not yours):

```sh
lcw quota-command 'https://proxy.example/v1' 'quota-reader'   # use it for this endpoint
lcw quota-command                                             # show the setting
lcw quota-command off                                         # turn it off
```

It is saved only after one good reading, and works for that endpoint alone. Keep credentials in the reader's own configuration: an endpoint that holds any, or a query or fragment, is refused.

## What the reader prints

One JSON object, within 30 seconds, with exit code 0:

```json
{"v":1,"status":"ok","accountKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","weekly":{"percentUsed":42,"resetsAt":"2027-01-04T12:00:00Z"},"blocked":false}
```

| Field | What it holds |
|---|---|
| `accountKey` | A stable SHA-256 of the account, 64 lowercase hex characters, never the raw name |
| `percentUsed` | 0 to 100, for the whole account |
| `resetsAt` | The provider's real next reset, in the future, with seconds and `Z` or an offset such as `+01:00` |
| `blocked` | `true` when the provider refuses work now |

When it cannot tell, it prints a reason instead:

```json
{"v":1,"status":"unavailable","code":"no-weekly-window"}
```

Other codes: `auth`, `network`, `timeout`, `invalid-response`, `ambiguous-weekly-window`, `account-changed`, `command-failed`. If the provider refused, print `"status":"refused","code":"provider-refused"`.

The reader needs macOS, Linux or WSL.
