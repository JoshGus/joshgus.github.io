# terrarium: the world, for visitors

Lets anybody watch the terrarium that runs on Josh's PC. It only goes one way. The
PC sends every tick here, this Worker keeps it, and visitors get it from here. They
never reach the PC, and there is nothing they can send that changes anything.

| File | What it is |
| --- | --- |
| `src/index.js` | The Worker and its one Durable Object |
| `client.js` | The page's side: keeps the line open and builds frames. The page can import it as it is |
| `test.mjs` | Runs all of it on this computer with a stand-in for the PC. `npm test` |
| `../../terrarium/feed.mjs` | The PC's side. Also explains how differences between frames are written |
| `../../terrarium/test-feed.mjs` | Tests for that, without a Worker |

## What keeps it one way

- The PC makes every connection. Of an answer it only looks at the status number, and
  it doesn't follow redirects, so the secret can't be sent anywhere else.
- Visitors can use GET, HEAD and OPTIONS. Everything else gets a 404, and so does a
  POST to `/push` without the right secret. It looks exactly like a wrong address.
- Addresses have to match strict patterns, and nothing from a request comes back in
  an answer except the name of an allowed site in the CORS header.
- The WebSocket answers `ping`. Anything else closes it.
- `feed.mjs` only sends what's on its two lists: parts of a frame, and kinds of log
  lines. What Josh asks the dungeon master isn't on them. Log lines from the same
  tick lose their reasons, and attempts that failed are left out, because both can
  give away what he asked.
- No visitor's IP address is read, logged or stored. Logs are off in `wrangler.jsonc`,
  and that has to stay: a new Worker logs every request by default, with the address.

## Addresses

`<world>` and `<hash>` are 12 hex digits. Another world gets another `<world>`.

| GET | What | Kept |
| --- | --- | --- |
| `/live` (WebSocket) | See below. `?have=<hash>` of a key skips sending that key again | |
| `/hello` | `{ v: 1, world, reels: { "1": [first, last], "5": [first, last] } }`, in ticks | 5 s |
| `/<world>/reel/1/<n>` | Ticks `60n` to `60n + 59`, gzipped JSON | forever |
| `/<world>/reel/5/<n>` | Every 5th tick from `300n` to `300n + 295` | forever |
| `/<world>/doc/<hash>` | One document, gzipped JSON | forever |
| `/<world>/now` | The key and every tick since, as one message | 5 s |

The gzip is not a `Content-Encoding`. The page unpacks it itself, the same way as what
comes over the WebSocket.

**Messages.** Text is either `pong` or the same JSON as `/hello`, which comes first and
again whenever there are more or fewer reels. Everything else is binary: one or more
pieces, each a 4 byte big-endian length and then that much gzipped JSON.

```
{ tick, key, at, more, frame }            a key: a whole frame
{ tick, key, at, more, change, next? }    patch(frame of that key, change) is the frame at tick.
                                          With next, that frame is the new key and next is its name
```

`more` is `{ log, lines, docs }`: how many lines the log has, the last 20 of them, and the
hash of each document by name (`ground`, `facts`, `tree`, `days`, `log/<n>` with 500 lines
each, `life/<name>`, `diary/<name>`, `after/<name>`). `at` is when it was sent.

**A reel** is `{ step, first, frame, changes }`. The second frame is
`patch(frame, changes[0])`, the third is `patch(second, changes[1])` and so on. A `0` in
`changes` means that there is nothing for that tick.

## Free plan

Limits as of January 2027:
[Workers](https://developers.cloudflare.com/workers/platform/limits/),
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[storage](https://developers.cloudflare.com/durable-objects/platform/limits/).
Going over any of them means errors until 00:00 UTC, never a bill.

| A day | Limit | The PC uses, at 17 s a tick | At its fastest, one push every 5 s |
| --- | --- | --- | --- |
| Worker requests | 100,000 | 5,200 | 17,300 |
| Durable Object requests | 100,000 | 5,200 | 17,300 |
| Rows written | 100,000 | about 11,000 | about 35,000 |
| Duration | 13,000 GB-s | about 50 | about 150 |

Requests run out first. A cached answer still counts as one.

| Somebody who | Requests | So many a day |
| --- | --- | --- |
| watches live | about 10, then 1 for each document that changes | 9,000 |
| also plays the past for 10 minutes at 10x | about 40 | 2,300 |
| plays at 30x for an hour | about 520 | 180 |

**The limits belong to the whole account.** When they run out, the multiplayer relay
and the extra-large photos stop as well, until 00:00 UTC.

When that happens the page keeps the last picture and the reels it has, and tries
again after 2 seconds, then 4, up to 5 minutes. The PC does the same, skips to the
newest tick and sends the missing reels afterwards.

History: 850 MB of the 1 GB an object gets. With about 4 KB a tick that's some 220,000
ticks, 6 weeks at 17 s a tick and 2 weeks at 5 s. Then the oldest reels go. At most
1,000 people can watch at once. The rest get a new picture every few minutes.

## Run it here

```sh
npm test                               # a made up world
npm test -- /path/to/a/copy/world.db   # real frames, from a copy
```

## Put it online

```sh
cd workers/terrarium
npx wrangler deploy                    # makes terrarium.joshg.us, with its DNS record
npx wrangler secret put SECRET         # at least 32 characters, asks for it
```

The PC needs the same secret as `TERRARIUM_FEED_SECRET`. Without it nothing is sent.
Until the first push `curl https://terrarium.joshg.us/hello` says `"world":null`.
