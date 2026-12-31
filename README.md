# MCP Trace Desk

Find the slowest tool call in a captured Model Context Protocol session. See which requests overlapped, which replies reported errors and which requests never received a reply in the capture.

Trace Desk runs locally in a browser or from the command line. Both use the [same analyzer](docs/trace.mjs). No installation, API keys or third-party runtime packages are required.

[Quick start](#quick-start) · [Input format](#input-format) · [CLI](#command-line) · [Contribute](CONTRIBUTING.md) · [MIT license](LICENSE)

## Quick start

Use Node.js 22 or later. From the repository root, run

```sh
node cli.mjs --demo
node scripts/standalone.mjs
```

Open `dist/MCP-Trace-Desk.html` directly in your browser. The self-contained file also works offline. For GitHub Pages, serve the [docs](docs/) directory from the main branch. It needs no build step.

The initial trace is synthetic. Select **Failed** and compare the two rows. The first shows an invalid-parameters RPC error. The second has a successful RPC exchange but the tool reported an error. Switch to **Pending** to find the last request with no captured reply.

| Demo requests | Succeeded | Failed | Pending | Median | P95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 9 | 2 | 1 | 367 ms | 916 ms |

Select **Import trace** to open a file, drop it into the dialog or paste JSON. Select **Export** to save aggregate JSON or Markdown for a bug report. Filters and sorting only affect the view. Exports cover the whole capture.

## Input format

Use a single JSON-RPC 2.0 message, a JSON array of events or a JSONL file with one event per line. The viewer reads captured messages in file order. It never contacts a server or replays a request.

```jsonl
{"ts":100,"message":{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"list_notes","arguments":{}}}}
{"ts":155,"message":{"jsonrpc":"2.0","id":7,"result":{"content":[]}}}
```

This example pairs the reply with request 7 and measures **55 ms**. Raw messages work too. Without timestamps, the report shows counts and leaves latency unavailable.

| Optional event field | Accepted value | Purpose |
| --- | --- | --- |
| `ts` | Non-negative integer milliseconds or ISO 8601 date and time with a zone | Start, end and duration. Keep one clock per trace. |
| `session` | String or safe integer | Separate simultaneous sessions. Use a local alias. |
| `direction` | `client->server` or `server->client` | Disambiguate calls in opposite directions. Set both sides of a pair. |

### Reading the result

- An ID is matched by session, original sender, value and type. String `"7"` and number `7` are distinct. Requests can complete out of order.
- Repeated in-flight IDs are **ambiguous**. Responses for that group cannot supply trustworthy durations. A reply with no matching request is an orphan.
- **Pending** means the capture contains no matching reply. It may have ended before the reply arrived. Notifications have no ID and do not enter the success rate.
- **Failed** includes JSON-RPC errors and `tools/call` results with `isError: true`. Success rate divides successful replies by all requests, including incomplete ones.
- P50 and P95 use the nearest rank among valid timed pairs, including failures. Reversed timestamps produce warnings. Missing timing stays unknown. Percentiles describe the loaded sample only.

## Command line

```sh
node cli.mjs --example > sample.jsonl
node cli.mjs sample.jsonl
node cli.mjs --example | node cli.mjs - --json
node cli.mjs sample.jsonl --check
```

The last command deliberately exits with code 1 on the supplied sample.

| Exit | Meaning |
| --- | --- |
| 0 | Analysis completed. With `--check`, the capture is also free of flagged conditions. |
| 1 | `--check` found failures, pending or ambiguous calls, or warnings. |
| 2 | Usage error, unreadable input, malformed JSON, oversized capture or no recognizable messages. |

## Limits and privacy

Use UTF-8 captures up to 5 MiB and 20,000 events. Export the JSON messages before importing transport logs such as raw SSE, HTTP headers or binary frames. Arrays represent event sequences. This tool checks the fields needed for pairing and reporting. It does not validate every MCP method's schema.

Remove secrets before importing. Tool and method names appear in the local view. Reports omit names, IDs, parameters, results, error text, file names and absolute timestamps. Aggregate timings and counts may still describe sensitive workloads. Review them before sharing. See [data handling](SECURITY.md).

## Development

```sh
node --test
node scripts/standalone.mjs
```

The [demo](docs/demo.mjs), [CLI](cli.mjs) and [tests](test/trace.test.mjs) use synthetic input. The browser app has no backend or analytics. For protocol background, see [MCP messages](https://modelcontextprotocol.io/specification/2025-11-25/basic) and [tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).
