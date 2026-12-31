import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { analyze, parseTrace, report, pretty, hasProblems, MAX_BYTES, MAX_EVENTS } from '../docs/trace.mjs'
import { demoTrace } from '../docs/demo.mjs'

const req = (id, ts, method = 'tools/list') => ({ jsonrpc: '2.0', id, ts, method })
const res = (id, ts, result = {}) => ({ jsonrpc: '2.0', id, ts, result })
const trace = (...events) => analyze(JSON.stringify(events))
const cli = (args, input = '') => spawnSync(process.execPath,
  [fileURLToPath(new URL('../cli.mjs', import.meta.url)), ...args], { input, encoding: 'utf8' })

test('demo has known metrics', () => {
  const t = analyze(demoTrace())
  assert.deepEqual(t.summary, {
    events: 24, requests: 12, notifications: 1, ok: 9, failed: 2, pending: 1,
    ambiguous: 0, timed: 11, p50Ms: 367, p95Ms: 916, maxMs: 916, spanMs: 3000,
    warnings: 0, issuesByKind: {}
  })
  assert.deepEqual(t.calls.filter(c => c.failure).map(c => c.failure), ['rpc', 'tool'])
})

test('accepts pretty JSON, UTF-8 BOM, JSONL, blank lines and CRLF', () => {
  const events = [req(0, 10), res(0, 10)]
  const lines = events.map(e => JSON.stringify(e)).join('\r\n\r\n')
  assert.deepEqual(analyze('\uFEFF' + lines), analyze(JSON.stringify(events, null, 2)))
  assert.equal(analyze(lines).summary.p95Ms, 0)
  assert.equal(analyze(JSON.stringify(events[0])).summary.pending, 1)
})

test('IDs preserve type and pair out of order', () => {
  const t = trace(req(1, 0), req('1', 1), req('01', 3), res('1', 5), res('01', 9), res(1, 10))
  assert.deepEqual(t.calls.map(c => c.duration), [10, 4, 6])
  assert.equal(hasProblems(t), false)
})

test('parallel sessions and opposite senders can use the same ID', () => {
  const wrap = (session, direction, message) => ({ session, direction, message })
  const c = 'client->server', s = 'server->client'
  const t = trace(wrap('one', c, req(1)), wrap('one', s, req(1)), wrap('two', c, req(1)),
    wrap('one', c, res(1)), wrap('two', s, res(1)), wrap('one', s, res(1)))
  assert.deepEqual(t.calls.map(v => v.reply), [6, 4, 5])
  assert.equal(t.summary.timed, 0)
  assert.equal(t.summary.p95Ms, null)
})

test('a reply from the wrong side cannot close a request', () => {
  const t = trace(...[req(1), res(1)].map(message => ({ message, direction: 'client->server' })))
  assert.equal(t.summary.pending, 1)
  assert.equal(t.summary.issuesByKind.orphan_response, 1)
})

test('overlapping IDs stay ambiguous and later reuse starts clean', () => {
  const t = trace(req(2, 1), req(2, 2), res(2, 3), res(2, 4), req(2, 5), res(2, 9))
  assert.deepEqual(t.calls.map(v => v.status), ['ambiguous', 'ambiguous', 'ok'])
  assert.equal(t.summary.issuesByKind.duplicate_id, 1)
  assert.equal(t.summary.timed, 1)
  assert.equal(t.summary.p95Ms, 4)
})

test('notifications do not create pending requests', () => {
  const s = trace(req(undefined, 0, 'notifications/initialized')).summary
  assert.equal(s.notifications, 1)
  assert.equal(s.requests, 0)
  assert.equal(s.pending, 0)
})

test('tool errors are distinguished from protocol errors', () => {
  const t = trace(req('a', 0, 'tools/call'), res('a', 4, { isError: true }),
    req(2, 5), { jsonrpc:'2.0', id:2, error:{ code:-32602, message:'Invalid params' } },
    req(3), res(3, 10, { isError: true }))
  assert.equal(t.calls[0].failure, 'tool')
  assert.equal(t.calls[1].code, -32602)
  assert.equal(t.calls[2].status, 'ok')
  assert.equal(t.summary.failed, 2)
})

test('clock offsets, reversed times and malformed dates', () => {
  const t = trace(req(1, '2026-05-20T10:00:00+05:30'), res(1, '2026-05-20T04:30:00.050Z'),
    req(2, 200), res(2, 100), req(3, '2026-02-30T00:00:00Z'), res(3, 303))
  assert.deepEqual(t.calls.map(c => c.duration), [50, null, null])
  assert.deepEqual(t.summary.issuesByKind, {clock_reversed: 1, invalid_timestamp: 1})
})

test('nearest-rank p95 does not simply return the maximum', () => {
  const s = trace(...Array.from({ length: 20 }, (_, i) => [req(i, 0), res(i, i + 1)]).flat()).summary
  assert.equal(s.p50Ms, 10)
  assert.equal(s.p95Ms, 19)
  assert.equal(s.maxMs, 20)
})

test('invalid rows are counted and cannot masquerade as successful replies', () => {
  const t = trace(req(1), res(1, 20, null), req(null), req(5.5), req(2 ** 53), null, {},
    { message: req(6), direction: 'wrong' }, { ...req(4), result:{} })
  assert.equal(t.summary.ok, 0)
  assert.equal(t.summary.pending, 1)
  assert.deepEqual(t.summary.issuesByKind, {
    invalid_response:1, invalid_id:3, invalid_message:2, invalid_envelope:1, invalid_request:1
  })
})

test('error messages report location without echoing input', () => {
  assert.throws(() => analyze('\n{}\nSECRET'), e => /line 3/.test(e.message) && !e.message.includes('SECRET'))
  for (const data of ['', '[]', 'null', '{}', '["abc"]']) assert.throws(() => analyze(data))
})

test('enforces both byte and event limits', () => {
  assert.throws(() => parseTrace('é'.repeat(MAX_BYTES / 2 + 1)), /5 MiB/)
  assert.throws(() => parseTrace('0\n'.repeat(MAX_EVENTS + 1)), /20,000/)
  assert.throws(() => parseTrace(JSON.stringify(Array(MAX_EVENTS + 1).fill(0))), /20,000/)
})

test('exports omit IDs, arguments, names, sessions, timestamps and result text', () => {
  const t = trace({session:'SECRET',ts:12345000,message:{
    ...req('SECRET', undefined, 'tools/call'),params:{name:'SECRET',arguments:{q:'SECRET'}}
  }},{session:'SECRET',ts:12345004,message:res('SECRET',undefined,{content:['SECRET']})})
  assert.equal(t.calls[0].name, 'SECRET')
  assert.doesNotMatch(report(t) + pretty(t), /SECRET|1234500/)
  assert.equal(JSON.parse(report(t)).p95Ms, 4)
})

test('CLI stdin, example trace and strict mode', () => {
  const clean = cli(['-', '--json', '--check'], JSON.stringify([req(1), res(1)]))
  assert.equal(clean.status, 0)
  assert.equal(JSON.parse(clean.stdout).ok, 1)
  const example = cli(['--example'])
  assert.equal(example.stdout, demoTrace())
  const flagged = cli(['-', '--check'], example.stdout)
  assert.equal(flagged.status, 1)
  assert.match(flagged.stdout, /Failed \| 2/)
  assert.equal(cli(['--demo']).status, 0)
})

test('CLI invalid inputs and incorrect arguments exit 2', () => {
  for (const result of [cli(['-'], 'SECRET'), cli(['-'], Buffer.from([0xff])), cli(['--bad']), cli([])]) {
    assert.equal(result.status, 2)
    assert.doesNotMatch(result.stderr, /SECRET/)
  }
})
