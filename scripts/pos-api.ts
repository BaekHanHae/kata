import { mkdtempSync, unlinkSync, rmdirSync, writeFile } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { localApp } from './pos-local'

const {server,db,token} = await localApp()
server.listen(Number(process.env.PORT ?? 8791),'127.0.0.1', () => {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing address')
  const url = 'http://127.0.0.1:'+address.port
  const directory = mkdtempSync(join(tmpdir(),'kata-pos-'))
  const pipe = join(directory,'env')
  execFileSync('mkfifo',['-m','600',pipe])
  console.log(url+'\nRun once in the POS server shell: source "'+pipe+'"')
  // A single reader receives the credential. No plaintext file is written.
  writeFile(pipe,`export KATA_API_URL=${url}\nexport KATA_APP_TOKEN=${token}\n`,error => {
    if (error) throw error
    unlinkSync(pipe)
    rmdirSync(directory)
  })
  for (const signal of ['SIGINT','SIGTERM'] as const) process.once(signal, () => {
    server.close()
    db.close()
    try { unlinkSync(pipe); rmdirSync(directory) } catch {}
    process.exit()
  })
})
