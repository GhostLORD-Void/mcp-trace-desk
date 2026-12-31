# Contributing to MCP Trace Desk

Start with a short, generated trace that illustrates one real debugging problem. Please keep production captures and private tool names out of public issues.

## First contributions

- Add a fixture for an edge case where a client and server send simultaneous requests.
- Improve keyboard navigation between the request list and inspector on narrow screens.
- Document how to export JSON messages from an MCP client you use. Include only synthetic data.

## Before opening a pull request

1. Reach a clear agreement on any input format or CLI changes in an issue.
2. Add a failing test to `test/trace.test.mjs` for parsing, matching or reporting changes.
3. Run `node --test` and `node scripts/standalone.mjs` with Node.js 22 or newer.
4. Open the generated HTML offline. Check the demo, import a trace, search, filter, and export both formats. Check that your private input does not appear in the exports.
5. Describe the change and provide the smallest synthetic reproduction. Include a screenshot for UI changes when useful.

Keep the analysis engine independent of the DOM and Node APIs. Runtime dependencies, network calls and changes to report fields need explicit discussion.
