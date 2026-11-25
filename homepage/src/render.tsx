import { renderToString } from 'react-dom/server'
import { App, metadata, paths } from './App'

export function pages() {
  return paths.map(path => ({
    path, ...metadata(path, 'en'),
    markup: renderToString(<App path={path} />),
  }))
}
