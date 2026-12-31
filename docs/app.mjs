import { analyze, MAX_BYTES, report, pretty } from './trace.mjs'
import { demoTrace } from './demo.mjs'

const $ = id => document.getElementById(id)
const node = (tag, cls = '', text = '') => {
  const n = document.createElement(tag)
  n.className = cls
  n.textContent = text
  return n
}
const fmt = n => n === null ? '—' : n < 1000 ? n + ' ms' : +(n / 1000).toFixed(3) + ' s'
const cap = { ok: 'Success', failed: 'Failed', pending: 'Pending', ambiguous: 'Ambiguous' }
const visible = s => s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '�').slice(0, 220)
const pageSize = 25
let trace, selected, filter, page, sort
const filters = [...document.querySelectorAll('[data-state]')]

function start(text, demo = false) {
  trace = analyze(text)
  const s = trace.summary
  $('source').textContent = demo ? 'Demo trace' : 'Local trace'
  $('meta').textContent = [s.events + (s.events === 1 ? ' event' : ' events'),
    s.notifications + (s.notifications === 1 ? ' notification' : ' notifications'),
    s.spanMs === null ? 'No timestamps' : fmt(s.spanMs) + ' captured'].join('  ·  ')
  $('total').textContent = s.requests
  $('success').textContent = s.requests ? +(s.ok * 100 / s.requests).toFixed(1) + '%' : '—'
  $('ratio').textContent = s.ok + ' of ' + s.requests
  $('p95').textContent = fmt(s.p95Ms)
  $('median').textContent = 'P50 ' + fmt(s.p50Ms)
  $('failures').textContent = s.failed
  $('waiting').textContent = s.pending + ' pending'
  const bins = Array(18).fill(0)
  for (const c of trace.calls) {
    if (c.start !== null) bins[Math.min(17, Math.floor(18 * (c.start - trace.first) / (s.spanMs || 1)))]++
  }
  $('shape').replaceChildren(...bins.map(v => {
    const bar = node('i')
    bar.style.height = (v ? 7 + 19 * v / Math.max(...bins) : 3) + 'px'
    return bar
  }))
  $('shape').hidden = !s.timed
  $('warnings').hidden = !s.warnings
  $('warnings').open = false
  $('warnings').querySelector('summary').textContent = s.warnings + ' trace warning' +
    (s.warnings === 1 ? '' : 's') + (s.warnings > 50 ? ' (first 50 shown)' : '')
  $('warnings').querySelector('ol').replaceChildren(...trace.issues.slice(0, 50)
    .map(w => node('li', '', 'Event ' + w.row + ' · ' + w.kind.replaceAll('_', ' '))))
  for (const button of filters) {
    const k = button.dataset.state
    button.hidden = k === 'ambiguous' && !s.ambiguous
    button.querySelector('span').textContent = k === 'all' ? s.requests : s[k]
  }
  $('axis').replaceChildren(...(s.spanMs ? [0, 1, 2, 3].map(i =>
    node('span', '', fmt(Math.round(s.spanMs * i / 3)))) :
    [node('span', '', 'Timeline')]))
  selected = trace.calls.find(c => c.status === 'failed') || trace.calls[0]
  filter = 'all'
  page = sort = 0
  $('query').value = ''
  draw()
}

function details(c) {
  const content = $('detail')
  content.replaceChildren()
  $('ordinal').textContent = c ? 'Event ' + c.row : ''
  if (!c) return content.append(node('p', '', 'Select a request to inspect it.'))
  const state = node('span', 'badge ' + c.status, cap[c.status])
  state.prepend(node('i', 'dot ' + c.status))
  content.append(state, node('h2', 'callname', visible(c.name)), node('code', 'method', visible(c.method)))
  const metadata = node('dl')
  const pairs = [
    ['Duration', fmt(c.duration)],
    ['Start offset', c.start === null ? '—' : fmt(c.start - trace.first)],
    ['Request', 'Event ' + c.row],
    ['Response', c.reply ? 'Event ' + c.reply : '—'],
    ['Sender', c.sender === 'unknown' ? 'Unspecified' : c.sender]
  ]
  for (const [tag, data] of pairs) metadata.append(node('dt', '', tag), node('dd', '', data))
  content.append(metadata)
  let title = 'Response received', note = 'The reply contained a result and no reported error.'
  if (c.failure === 'rpc') {
    title = 'RPC error ' + c.code
    note = new Map([[-32602, 'Invalid parameters. Check the tool name and required fields against its input schema.'],
      [-32601, 'Method not found. Compare the requested method with the server capabilities.'],
      [-32603, 'Internal error. Check the server logs for the matching request.']]).get(c.code) ||
      'The server returned a JSON-RPC error. Check its logs for the matching request.'
  } else if (c.failure === 'tool') {
    title = 'Tool reported an error'
    note = 'The reply set isError to true. Check the tool inputs and access permissions.'
  } else if (c.status === 'pending') {
    title = 'No reply in this trace'
    note = 'Check whether the capture ended early or a response is missing.'
  } else if (c.status === 'ambiguous') {
    title = 'Overlapping request IDs'
    note = 'Add a session and direction for each event, or assign distinct IDs to concurrent calls.'
  }
  const info = node('div', 'note ' + c.status)
  info.append(node('b', '', title), node('p', '', note))
  content.append(info)
}

function item(c) {
  const el = node('button', 'row call ' + c.status)
  const label = node('span', 'name')
  const title = node('bdi', '', visible(c.name))
  label.append(node('i', 'dot ' + c.status), title)
  const lane = node('span', 'lane')
  if (c.start !== null) {
    const bar = node('i')
    const { spanMs } = trace.summary
    const left = 100 * (c.start - trace.first) / (spanMs || 1)
    bar.style.left = 'min(' + left + '%, calc(100% - 3px))'
    const width = c.duration !== null ? 100 * c.duration / (spanMs || 1) : c.reply ? 0 : 100 - left
    bar.style.width = width + '%'
    lane.append(bar)
  }
  const duration = c.status === 'pending' ? 'Pending' : c.status === 'ambiguous' ? 'Unclear' : fmt(c.duration)
  el.append(label, lane, node('span', 'duration', duration))
  el.title = visible(c.name) + ' · ' + cap[c.status]
  el.setAttribute('aria-label', el.title + ' · ' + duration)
  el.setAttribute('aria-pressed', String(c === selected))
  el.onclick = () => {
    selected = c
    $('rows').querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false')
    el.setAttribute('aria-pressed', 'true')
    details(c)
    if (window.innerWidth <= 850) {
      $('inspector').focus({ preventScroll: true })
      $('inspector').scrollIntoView({ block: 'nearest' })
    }
  }
  return el
}

function draw() {
  const term = $('query').value.trim().toLowerCase()
  const all = trace.calls.filter(c => (filter === 'all' || filter === c.status) &&
    (!term || [c.name, c.method].some(s => s.toLowerCase().includes(term))))
  if (sort) all.sort((a, b) => a.duration === b.duration ? 0 : a.duration === null ? 1 :
    b.duration === null ? -1 : sort * (a.duration - b.duration))
  const startRow = page * pageSize
  const current = all.slice(startRow, startRow + pageSize)
  if (!current.includes(selected)) selected = current[0]
  for (const btn of filters) btn.setAttribute('aria-pressed', String(btn.dataset.state === filter))
  $('order').querySelector('span').textContent = sort === 1 ? '↑' : sort === -1 ? '↓' : '↕'
  $('rows').replaceChildren(...current.map(item))
  if (!all.length) $('rows').append(node('p', 'empty', trace.calls.length ?
    'No matches. Try another filter or search.' : 'This trace contains no requests.'))
  $('count').textContent = (all.length > pageSize ? (startRow + 1) + '–' + (startRow + current.length) +
    ' of ' : '') + all.length + (all.length === 1 ? ' request' : ' requests')
  $('prev').parentElement.hidden = all.length <= pageSize
  $('prev').disabled = page === 0
  $('next').disabled = startRow + pageSize >= all.length
  details(selected)
}
$('query').oninput = () => { page = 0; draw() }
$('order').onclick = () => { page = 0; sort = sort === 0 ? -1 : sort === -1 ? 1 : 0; draw() }
$('prev').onclick = () => { page--; draw() }
$('next').onclick = () => { page++; draw() }
for (const btn of filters) btn.onclick = () => { filter = btn.dataset.state; page = 0; draw() }
$('guide').onclick = () => $('manual').showModal()
$('import').onclick = () => $('load').showModal()
for (const btn of document.querySelectorAll('.close')) btn.onclick = () => btn.closest('dialog').close()
$('reset').onclick = () => start(demoTrace(), true)
$('tryExample').onclick = () => { $('manual').close(); $('load').showModal(); $('example').click() }

let readID = 0
function clearForm() {
  readID++
  $('file').value = $('paste').value = $('inputError').textContent = ''
  $('filename').textContent = 'Choose a file or drop it here'
  $('run').disabled = false
}
$('load').onclose = clearForm
$('example').onclick = () => { clearForm(); $('paste').value = demoTrace() }
$('run').onclick = () => {
  try {
    const value = $('paste').value
    start(value, value.trim() === demoTrace().trim())
    $('load').close()
  } catch (error) { $('inputError').textContent = error.message }
}
async function readFile(file) {
  if (!file) return
  clearForm()
  const id = readID
  if (file.size > MAX_BYTES) { $('inputError').textContent = 'File exceeds 5 MiB.'; return }
  $('run').disabled = true
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    if (id !== readID) return
    $('paste').value = value
    $('filename').textContent = visible(file.name)
  } catch {
    if (id === readID) $('inputError').textContent = 'Cannot read this file. Use UTF-8 text.'
  } finally { if (id === readID) $('run').disabled = false }
}
$('paste').oninput = () => { readID++; $('run').disabled = false; $('inputError').textContent = '' }
$('file').onchange = e => readFile(e.target.files[0])
$('drop').ondragover = e => e.preventDefault()
$('drop').ondrop = e => { e.preventDefault(); readFile(e.dataTransfer.files[0]) }

function menu(open) {
  $('options').hidden = !open
  $('exports').setAttribute('aria-expanded', String(open))
}
$('exports').onclick = () => menu($('options').hidden)
document.addEventListener('click', e => { if (!e.target.closest('#exports')) menu(false) })
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('options').hidden) { menu(false); $('exports').focus() }
})
let timer
function show(message) {
  clearTimeout(timer)
  $('notice').textContent = message
  $('notice').hidden = false
  timer = setTimeout(() => { $('notice').hidden = true }, 2700)
}
function save(value, ext) {
  const a = node('a')
  const url = URL.createObjectURL(new Blob([value], {type: ext === 'json' ? 'application/json' : 'text/markdown'}))
  a.href = url
  a.download = 'trace-summary.' + ext
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
$('json').onclick = () => save(report(trace), 'json')
$('markdown').onclick = () => save(pretty(trace), 'md')
$('copyReport').onclick = async () => {
  try { await navigator.clipboard.writeText(pretty(trace)); show('Summary copied') }
  catch { show('Clipboard unavailable. Download the Markdown report.') }
}
start(demoTrace(), true)
