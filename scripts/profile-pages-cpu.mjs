import { execFileSync } from 'node:child_process'

const fixture = '^(R1 confirmed invoice|MCP agent proposals|preview keeps both types|product exchange serializes)'
const iterations = Number(process.argv[2] ?? 12)
if (!Number.isSafeInteger(iterations) || iterations < 2) throw new Error('Supply at least two iterations')
const measurements = new Map()
for (let i = 0; i < iterations; i++) {
  const result = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', '--test',
    '--test-concurrency=1', '--test-name-pattern=' + fixture, 'validation/test-t04.ts', 'validation/test-p03.ts', 'validation/test-p06.ts'],
  { encoding: 'utf8', env: { ...process.env, KATA_CPU_PROFILE: '1', TSX_TSCONFIG_PATH: 'tsconfig.app.json' } })
  for (const match of result.matchAll(/^# kata-profile (\{.*\})$/gm)) {
    const { label, elapsedMs, cpuMs } = JSON.parse(match[1])
    if (!measurements.has(label)) measurements.set(label, [])
    measurements.get(label).push({ elapsedMs, cpuMs })
  }
}
function percentile(samples, field, fraction) {
  const sorted = samples.map(sample => sample[field]).sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(3)
}
if (measurements.size !== 10 || [...measurements.values()].some(samples => samples.length !== iterations)) {
  throw new Error('Unexpected profile coverage or sample count')
}
console.log('| Local operation | n | elapsed p50 ms | elapsed p95 ms | process CPU p50 ms | process CPU p95 ms |')
console.log('|---|---:|---:|---:|---:|---:|')
for (const [label, samples] of measurements) {
  console.log('| ' + [label, samples.length, ...['elapsedMs', 'cpuMs'].flatMap(field =>
    [0.5, 0.95].map(fraction => percentile(samples, field, fraction)))].join(' | ') + ' |')
}
