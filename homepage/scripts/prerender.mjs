import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'

const temporary = await mkdtemp('.prerender-')
try {
  await build({ publicDir: false, build: {
    ssr: 'src/render.tsx', outDir: temporary, emptyOutDir: true,
  } })
  const { pages } = await import(`../${temporary}/render.js`)
  const shell = await readFile('dist/index.html', 'utf8')
  for (const { path, markup, title, description } of pages()) {
    const folder = join('dist', path.slice(1))
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'index.html'), shell
      .replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`)
      .replace(/(<meta name="description" content=")[^"]*(")/, (_, open, close) => open + description + close)
      .replace('<div id="root"></div>', () => `<div id="root">${markup}</div>`))
  }
} finally {
  await rm(temporary, { recursive: true, force: true })
}
