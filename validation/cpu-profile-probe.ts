import { cpuUsage } from 'node:process'

export async function profileStep<T>(label: string, run: () => Promise<T>): Promise<T> {
  if (!process.env.KATA_CPU_PROFILE) return run()
  const start = performance.now()
  const cpu = cpuUsage()
  const result = await run()
  const { user, system } = cpuUsage(cpu)
  console.log('kata-profile ' + JSON.stringify({ label, elapsedMs: performance.now() - start, cpuMs: (user + system) / 1000 }))
  return result
}
