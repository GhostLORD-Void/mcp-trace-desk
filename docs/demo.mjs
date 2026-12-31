// A synthetic session with parallel tool calls and a pending final request.
export function demoTrace() {
  const rows = []
  const push = (ts, m) => rows.push({ ts, message: { jsonrpc: '2.0', ...m } })
  function pair(id, start, duration, name, outcome) {
    const native = name.includes('/') || name === 'initialize'
    push(start, native ? { id, method: name } :
      { id, method: 'tools/call', params: { name, arguments: {} } })
    if (duration === null) return
    if (outcome === 'rpc') {
      push(start + duration, { id, error: { code: -32602, message: 'Invalid params' } })
    } else {
      const result = outcome === 'tool' ? { isError: true, content: [] } : {}
      push(start + duration, { id, result })
    }
  }
  pair(1, 0, 102, 'initialize')
  push(103, { method: 'notifications/initialized' })
  pair(2, 120, 184, 'tools/list')
  pair(3, 345, 367, 'repository_list')
  pair(4, 400, 196, 'account_get')
  pair(5, 744, 916, 'pulls_list')
  pair(6, 810, 638, 'file_get', 'rpc')
  pair(7, 1470, 285, 'file_get')
  pair(8, 1670, 440, 'branches_list')
  pair(9, 1766, 762, 'issues_list')
  pair(10, 2130, 298, 'runs_list', 'tool')
  pair(11, 2500, 500, 'commits_list')
  pair(12, 2690, null, 'compare_refs')
  return rows.sort((a, b) => a.ts - b.ts).map(r => JSON.stringify(r)).join('\n') + '\n'
}
