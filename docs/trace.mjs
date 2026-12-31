// Keep this module independent of the browser and Node. It never stores payloads.
export const MAX_BYTES = 5 * 1024 * 1024
export const MAX_EVENTS = 20000
const own = (obj, k) => Object.hasOwn(obj, k)
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const validID = v => typeof v === 'string' || Number.isSafeInteger(v)
const direction = new Map([['client->server', 'client'], ['server->client', 'server']])
const other = { client: 'server', server: 'client', unknown: 'unknown' }

export function parseTrace(text) {
  if (typeof text !== 'string') throw Error('Expected text.')
  if (text.length > MAX_BYTES || new TextEncoder().encode(text).length > MAX_BYTES)
    throw Error('Trace exceeds 5 MiB. Split it by session.')
  const input = text.replace(/^\uFEFF/, '')
  if (!input.trim()) throw Error('Add a JSON array, a JSON object or one message per line.')
  let parsed
  try { parsed = JSON.parse(input) } catch {
    const lines = input.split(/\r?\n/)
    parsed = []
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue
      if (parsed.length >= MAX_EVENTS) throw Error('Trace exceeds 20,000 events.')
      try { parsed.push(JSON.parse(line)) }
      catch { throw Error('Invalid JSON on line ' + (i + 1) + '. Check the input format.') }
    }
  }
  const events = Array.isArray(parsed) ? parsed : [parsed]
  if (!events.length) throw Error('Trace is empty.')
  if (events.length > MAX_EVENTS) throw Error('Trace exceeds 20,000 events.')
  return events
}

function stamp(value) {
  if (value === undefined) return null
  if (Number.isSafeInteger(value) && value >= 0) return value
  if (typeof value === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) {
    const [year, month, day] = value.slice(0, 10).split('-').map(Number)
    if (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate() ||
        Number(value.slice(11, 13)) > 23) return NaN
    const time = Date.parse(value)
    if (Number.isSafeInteger(time) && time >= 0) return time
  }
  return NaN
}

function nameOf(m) {
  return m.method === 'tools/call' && typeof m.params?.name === 'string' && m.params.name
    ? m.params.name : m.method
}

export function analyze(text) {
  const events = parseTrace(text)
  const calls = [], issues = [], inflight = new Map()
  let notifications = 0, first = Infinity, last = -Infinity, recognized = 0
  for (const [index, event] of events.entries()) {
    const row = index + 1
    const warn = kind => issues.push({ row, kind })
    const wrapped = record(event) && own(event, 'message') && !own(event, 'jsonrpc')
    const m = wrapped ? event.message : event
    if (!record(m) || m.jsonrpc !== '2.0') { warn('invalid_message'); continue }
    const origin = event.direction === undefined ? 'unknown' : direction.get(event.direction)
    const session = event.session === undefined ? '' : event.session
    if (!origin || !validID(session)) { warn('invalid_envelope'); continue }
    const t = stamp(event.ts)
    const at = Number.isNaN(t) ? null : t
    if (Number.isNaN(t)) warn('invalid_timestamp')
    const request = own(m, 'method')
    const error = own(m, 'error'), result = own(m, 'result')
    if (request) {
      if (typeof m.method !== 'string' || !m.method.trim() || error || result) {
        warn('invalid_request'); continue
      }
    } else if (error === result || (result && !record(m.result)) ||
               (error && (!record(m.error) || !Number.isSafeInteger(m.error.code) ||
                 typeof m.error.message !== 'string'))) {
      warn('invalid_response'); continue
    }
    if ((!request || own(m, 'id')) && !validID(m.id)) { warn('invalid_id'); continue }
    recognized++
    if (at !== null) { first = Math.min(first, at); last = Math.max(last, at) }
    if (request && !own(m, 'id')) { notifications++; continue }
    const sender = request ? origin : other[origin]
    const key = JSON.stringify([session, sender, m.id])
    if (request) {
      const call = { row, reply: null, name: nameOf(m), method: m.method, sender,
        start: at, end: null, duration: null, status: 'pending', failure: null, code: null }
      calls.push(call)
      // Overlapping IDs have no trustworthy pairing. Consume the corresponding
      // responses without assigning them to either request.
      const prev = inflight.get(key)
      if (prev) {
        if (prev.call) prev.call.status = 'ambiguous'
        call.status = 'ambiguous'
        inflight.set(key, { remaining: prev.remaining + 1 })
        warn('duplicate_id')
      } else inflight.set(key, { call, remaining: 1 })
      continue
    }
    const found = inflight.get(key)
    if (!found) { warn('orphan_response'); continue }
    if (--found.remaining === 0) inflight.delete(key)
    const call = found.call
    if (!call) continue
    call.reply = row
    call.end = at
    if (at !== null && call.start !== null) {
      if (at >= call.start) call.duration = at - call.start
      else warn('clock_reversed')
    }
    if (error) {
      call.failure = 'rpc'
      call.code = m.error.code
    } else if (call.method === 'tools/call' && m.result?.isError === true) {
      call.failure = 'tool'
    }
    call.status = call.failure ? 'failed' : 'ok'
  }
  if (!recognized) throw Error('No valid JSON-RPC 2.0 messages. See the example format.')
  const times = calls.map(c => c.duration).filter(t => t !== null).sort((a, b) => a - b)
  const quantile = q => times[Math.ceil(q * times.length) - 1] ?? null
  const count = status => calls.filter(c => c.status === status).length
  const issuesByKind = {}
  for (const { kind } of issues) issuesByKind[kind] = (issuesByKind[kind] ?? 0) + 1
  const summary = {
    events: events.length, requests: calls.length, notifications,
    ok: count('ok'), failed: count('failed'), pending: count('pending'),
    ambiguous: count('ambiguous'), timed: times.length, p50Ms: quantile(0.50),
    p95Ms: quantile(0.95), maxMs: times.at(-1) ?? null,
    spanMs: first === Infinity ? null : last - first,
    warnings: issues.length, issuesByKind
  }
  return { summary, calls, issues, first: first === Infinity ? null : first }
}

// Export only the fixed aggregate fields. Never include names, IDs, request
// arguments, file paths, response text, session names or absolute timestamps.
export function report(trace) {
  return JSON.stringify({ format: 'mcp-trace-desk/1', ...trace.summary }, null, 2) + '\n'
}

export function pretty(trace) {
  const s = trace.summary
  const ms = x => x === null ? 'n/a' : x + ' ms'
  const rows = [
    ['Events', s.events], ['Notifications', s.notifications], ['Requests', s.requests],
    ['Succeeded', s.ok], ['Failed', s.failed], ['Pending', s.pending], ['Ambiguous', s.ambiguous],
    ['Timed requests', s.timed], ['Median', ms(s.p50Ms)], ['P95', ms(s.p95Ms)],
    ['Slowest', ms(s.maxMs)], ['Trace span', ms(s.spanMs)], ['Warnings', s.warnings],
    ...Object.entries(s.issuesByKind).sort()
  ]
  return ['# MCP trace summary', '', '| Metric | Value |', '| --- | ---: |',
    ...rows.map(([key, value]) => '| ' + key + ' | ' + value + ' |'), ''].join('\n')
}

export function hasProblems(trace) {
  const s = trace.summary
  return Boolean(s.failed || s.pending || s.ambiguous || s.warnings)
}
