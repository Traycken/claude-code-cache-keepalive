# Keeping Claude Code's prompt cache warm with `/btw`

**Result: it works, on Opus, Sonnet and Haiku.** A one-word `/btw` side question, sent before the one-hour prompt cache expired, kept the main conversation's cache alive past its original expiry. After 76 minutes, the refreshed conversation read back 99.9% of its context from cache. The identical setup without the refresh had to write 77% of its context again. That first test used Claude Opus 5.6; a [second test](#second-test-sonnet-and-haiku) gave the same result on Claude Sonnet 5.6 and Claude Haiku 5.5.

> Unofficial. Not affiliated with or endorsed by Anthropic. These are two small tests on one machine; see [Limits](#limits).

## The problem

Every message in Claude Code sends the whole conversation again. Prompt caching makes that cheap, as long as the cached copy is still alive. In our sessions, on a Claude Pro subscription, cache entries were written with a **1-hour** lifetime. If you come back after more than an hour, the next message has to write most of the context to the cache again.

[Anthropic's documentation](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) says that a cache entry's lifetime is refreshed, at no additional cost, each time it is used. So any request that reuses the same prefix should restart the clock. The open question was whether a `/btw` side question really reuses the *main conversation's* cache entry, or only looks like it does.

## The method

Before the hour is up, type this in the session:

```
/btw Reply with just: ok
```

`/btw` sends the existing conversation plus a side question, and leaves the main conversation unchanged. Nothing is added to its history.

## The test

Two fresh sessions with the same setup. Each read a different text file, then sat idle. (Our prompts were in French; they are translated here.)

| | A (refreshed) | B (control) |
|---|---|---|
| 0 min | reads its file, 47k tokens of context | reads its file, 66k tokens of context |
| 50 min | one `/btw` | nothing |
| 60 min | *original cache expiry* | *original cache expiry* |
| 76 min | normal message: "reply with just ok" | same message |

The second message was sent 76 minutes after the first, so the original one-hour entries had expired. Only the refresh could explain a cache hit in A. B was messaged first.

### Measurements

| Call | Cache read | Cache written | Uncached | Read from cache |
|---|---:|---:|---:|---:|
| A, `/btw` at 50 min | 47,098 | 4 | 273 | 99.4% |
| **A, message at 76 min** | **47,102** | **51** | 2 | **99.9%** |
| **B, message at 76 min** | **15,316** | **50,897** | 2 | **23.1%** |

- The `/btw` call read A's entire cached context, which shows it uses the same prefix as the conversation.
- 26 minutes later, past the original expiry, a normal message still found all of it.
- B still read 15,316 tokens. That is exactly what B had read on its very first call, so it is most likely the opening part shared by all sessions (system prompt and tools), kept alive by other sessions running at the time.

B ended up larger than A because Claude took one extra step in B. The comparison is therefore between each session and its own context, not between raw token counts.

### What it is worth

At [API list prices](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) for Claude Opus 5.6 in December 2026 ($4 per million input tokens, $8 for 1-hour cache writes, $0.20 for cache reads, $20 for output):

| | Cost |
|---|---:|
| The `/btw` refresh | $0.011 |
| A's message at 76 min | $0.010 |
| *Estimate:* A's message without the refresh | $0.258 |
| B's message at 76 min (measured tokens) | $0.410 |

The estimate assumes A would have kept only the same 15,316 shared tokens as B. Message costs exclude the few output tokens. On those numbers, one refresh costs about 4% of what it saves, and refreshing stops paying off after roughly 23 refreshes without a real message.

These are API prices. We did not measure how cache reads and writes count against subscription usage limits.

## Second test: Sonnet and Haiku

Six new sessions on 27 December 2026, at `medium` effort: for each model, two refreshed sessions and one control. Each received a different generated text, for about 35k tokens of context. The refreshed sessions got one side question at 50 minutes. The final message, "reply with just ok", was sent after 76 minutes in the controls and 78 minutes in the refreshed sessions.

| Session | Refreshed | Cache read | Cache written | Read from cache | Cost of the final message |
|---|---|---:|---:|---:|---:|
| Sonnet 5.6, no. 1 | yes | 34,824 | 51 | **99.8%** | $0.004 |
| Sonnet 5.6, no. 2 | yes | 34,800 | 51 | **99.8%** | $0.004 |
| Sonnet 5.6, control | no | 4,220 | 30,733 | **12.1%** | $0.123 |
| Haiku 5.5, no. 1 | yes | 35,153 | 74 | **99.8%** | $0.0004 |
| Haiku 5.5, no. 2 | yes | 35,144 | 74 | **99.8%** | $0.0004 |
| Haiku 5.5, control | no | 4,397 | 30,698 | **12.5%** | $0.006 |

Costs use API list prices for December 2026 and exclude the few output tokens. The message after the break cost about 33 times less on Sonnet and 17 times less on Haiku, although on Haiku the amount saved is tiny.

Two differences from the first test:

- **Side questions were sent by a script**, through Claude Code's non-interactive mode (a `side_question` control request) instead of typing `/btw` in the terminal. Their own cache usage was not recorded, so the evidence is the final message.
- **The sessions were interrupted.** After the refreshes and before the final messages, the test script was stopped because the PC was low on memory. All six conversations, controls included, were reopened with `--resume` for the final message.

## Practical advice

- **Refresh before expiry, not after.** Once the entry is gone, the `/btw` itself pays for writing the context again.
- **Check that it worked.** A refresh that reads much less than the full context has kept nothing. In an earlier trial on a recently compacted conversation, a refresh read only about half of the context. Our app stops automatic refreshes below 90%.
- **Cap the number of refreshes.** For a short conversation, or a break of many hours, letting the cache expire can be cheaper.
- **Taking a long break? Consider `/compact` while the cache is still warm.** A smaller context is cheaper to rebuild.
- **Know your lifetime.** The API default is 5 minutes, not one hour. Check the `cache_creation` field in your session file: `ephemeral_1h_input_tokens` or `ephemeral_5m_input_tokens`.

## Check it yourself

[`cache-usage.mjs`](cache-usage.mjs) prints the cache usage of every call in a session, side questions included. It needs Node.js and nothing else, reads local files only, and prints token counts, never message content.

```
node cache-usage.mjs <session-id>
```

1. Open two new sessions and have each read a different large file. Different files matter: with the same content, the two sessions could share a cache entry.
2. Leave both idle. At about 50 minutes, send the `/btw` in one of them only.
3. After about 75 minutes, send a short message in each, starting with the one you did not refresh.
4. Run the script on both sessions and compare `cache read` and `cache written` on the last line.

If you get a different result, please open an issue with the script's output, your Claude Code version and your model.

## Limits

- Small samples: one refreshed session and one control on Opus, two refreshed sessions and one control each on Sonnet and Haiku.
- Claude Code 2.1.357 (Opus test) and 2.1.358 (Sonnet and Haiku test) on Windows, December 2026.
- Effort levels were not compared. The second test used `medium` only.
- Tested only on a Claude **Pro** subscription, with one account. Other plans and API keys were not tested, and their cache lifetime may differ.
- A single refresh was tested. Chaining several should work the same way, but we did not measure it over several hours.
- The location and format of Claude Code's session files are internal details and can change in any version. So can the way `/btw` builds its request.
- Cache behavior is decided on the server and can change without notice.

## License

[MIT](LICENSE)
