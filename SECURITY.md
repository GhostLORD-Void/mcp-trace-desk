# Data handling and security

Treat traces as sensitive. Prefer a local build from reviewed source for private captures. Redact secrets, customer data and tokens before opening files. The browser displays request names and numeric error codes, which can be sensitive in screenshots.

The application parses input locally. It does not replay tool calls, persist captures in browser storage or send telemetry. Both export formats contain aggregate counts, relative timings and warning categories. Inspect reports before sharing them. Browser extensions and operating system clipboard history are outside the application's control.

For a sensitive issue, use GitHub private vulnerability reporting if available. Otherwise open an issue asking the maintainer for a private contact channel. Omit private traces and reproduction details until a secure channel is available.
