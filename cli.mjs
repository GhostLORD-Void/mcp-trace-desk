import { createReadStream } from 'node:fs'
import { analyze, MAX_BYTES, hasProblems, pretty, report } from './docs/trace.mjs'
import { demoTrace } from './docs/demo.mjs'

const help = [
  'MCP Trace Desk',
  'Usage: node cli.mjs <trace.jsonl | - | --demo> [--json] [--check]',
  '       node cli.mjs --example',
  'Use - for stdin. --example prints synthetic JSONL.',
  'Exit 0 for success, 1 for findings with --check, 2 for invalid input.'
].join('\n')

async function load(source) {
  const stream = source === '-' ? process.stdin : createReadStream(source)
  const chunks = []
  let size = 0
  try {
    for await (const chunk of stream) {
      size += chunk.length
      if (size > MAX_BYTES) throw Error('limit')
      chunks.push(chunk)
    }
  } catch {
    if (size > MAX_BYTES) throw Error('Trace exceeds 5 MiB. Split it by session.')
    throw Error('Could not read the input.')
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)) }
  catch { throw Error('Trace must be UTF-8.') }
}

async function main(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(help)
  if (args.length === 1 && args[0] === '--example') return process.stdout.write(demoTrace())
  const sources = args.filter(a => !['--json', '--check'].includes(a))
  const source = sources[0]
  if (sources.length !== 1 || (source.startsWith('-') && !['-', '--demo'].includes(source)))
    throw Error(help)
  const trace = analyze(source === '--demo' ? demoTrace() : await load(source))
  process.stdout.write(args.includes('--json') ? report(trace) : pretty(trace))
  if (args.includes('--check') && hasProblems(trace)) process.exitCode = 1
}
main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 2 })
