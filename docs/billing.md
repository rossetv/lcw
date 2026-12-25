# How LCW counts your allowance

LCW stops starting new work at your usage mark. What the mark is measured against depends on how you pay.

| You pay by | LCW counts | The mark, until you change it |
|---|---|---|
| Subscription | The week's usage, as Claude Code reports it | 75% of the week |
| API key, Bedrock or Vertex | Dollars this computer spent in the last 7 days | 75% of your weekly cap |
| A proxy backed by a subscription | Dollars, until you give it a [quota reader](#a-proxy-backed-by-a-subscription) | then 75% of the week |

LCW works out which from how you are signed in. On a subscription there is nothing to set up, and a run paused at the mark carries on after the week resets. You change the mark by telling Claude, for that session: "run up to 90%", or "finish this regardless of the limit".

## API key

The dollars are Claude Code's own estimate, added up across your sessions on this computer over any 7 days.

The weekly cap is what you allow yourself in those 7 days. It is $4,000 until you say otherwise, and LCW asks you about it above the prompt.

| Say | What changes |
|---|---|
| "my weekly cap is now 5000" | The cap, for this and later sessions |
| "run up to 80%" | This session stops at 80% of the cap |
| "run up to $5,500" | This session stops at that many dollars |

A run paused at the mark tries again at 08:00, and carries on if the spend is below the mark by then. The session has to be open.

### Your real spend

The estimate can be far off, above all for another provider's model. If you can get your true figure from a command, say "Set up my LCW spend check." Claude asks for the command, or offers to write one.

The command must print the dollars spent in the last 7 days as one number, such as `1240.55`, exit with code 0 and finish within 30 seconds. Its figure then replaces LCW's estimate.

LCW's status rows are what run it, about once a minute. If you kept a status line of your own, the command is not run again after setup: that one reading runs down over the next 7 days, later spending never counts towards your mark and nothing warns you, so if you rely on the dollar mark, say "set up LCW" and keep LCW's status rows.

## A proxy backed by a subscription

If `ANTHROPIC_BASE_URL` points at such a proxy, dollars are the wrong measure. A small program of yours, the quota reader, can give LCW the real weekly figure.

<p align="center">
  <img src="pictures/quota.svg" width="830" alt="How LCW gets the real usage figure behind a proxy. About every five minutes it runs your reader, a small program of yours, which asks your provider and prints one line of JSON. At 42% used, below your mark of 75%, work goes on; at 78%, or with no good reading, new work waits until a new good reading is below the mark.">
</p>

### Write the reader

This one asks a made-up provider. Change the address, the key and the field names to match yours, and save it as `~/quota-reader.mjs`.

```js
import { createHash } from 'node:crypto'

const print = (result) => console.log(JSON.stringify({ v: 1, ...result }))

try {
  const res = await fetch('https://proxy.example/usage', {
    headers: { authorization: `Bearer ${process.env.PROXY_KEY}` },
    signal: AbortSignal.timeout(20000),
  })
  if (res.ok) {
    const data = await res.json()
    print({
      status: 'ok',
      accountKey: createHash('sha256').update(data.account).digest('hex'),
      weekly: { percentUsed: data.used_percent, resetsAt: data.resets_at },
      blocked: data.paused,
    })
  } else {
    print({ status: 'unavailable', code: res.status === 401 ? 'auth' : 'network' })
  }
} catch {
  print({ status: 'unavailable', code: 'network' })
}
```

Run `node ~/quota-reader.mjs`. A good reading looks like this:

```json
{"v":1,"status":"ok","accountKey":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","weekly":{"percentUsed":42,"resetsAt":"2099-01-05T12:00:00Z"},"blocked":false}
```

| Field | What it holds |
|---|---|
| `accountKey` | A SHA-256 of something that names the account, 64 lowercase hex characters |
| `percentUsed` | 0 to 100, for the whole account |
| `resetsAt` | The next reset, still to come, with seconds and `Z` or an offset such as `+01:00` |
| `blocked` | `true` when the provider refuses work now |

When the reader cannot tell, it prints a reason, and still exits with code 0:

```json
{"v":1,"status":"unavailable","code":"no-weekly-window"}
```

The other codes are `auth`, `network`, `timeout`, `invalid-response`, `ambiguous-weekly-window`, `account-changed` and `command-failed`. If the provider refused you, print this:

```json
{"v":1,"status":"refused","code":"provider-refused"}
```

### Set it up

Tell Claude: "Use `node ~/quota-reader.mjs` as LCW's quota reader for `https://proxy.example`". Give the address exactly as `ANTHROPIC_BASE_URL` has it. LCW may also offer this above the prompt, as "Set up quota check".

It is saved only after one good reading within 30 seconds. It applies to that address alone, so an address with a user name, a `?` or a `#` in it is refused. Keep your key out of the command: the reader takes it from your environment or a file of its own.

Ask Claude what the quota reader says, or to turn it off.

A reading that is failed, refused or more than 10 minutes old holds new work, even if the one before it was fine. A reset alone does not release it; a new good reading does.
