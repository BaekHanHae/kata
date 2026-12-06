import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

// Keep the generated Pages dispatcher as the fallback. Refuse to package
// when the generated routes or middleware no longer match the verified shape.
const [input, output] = process.argv.slice(2)
assert(input && output, 'Usage: node scripts/package-pages-auth.mjs <compiled Worker JS> <Pages build directory>')
const source = readFileSync(input, 'utf8')
const file = ts.createSourceFile(input, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
assert.equal(file.parseDiagnostics.length, 0, 'Cannot parse the generated Pages Worker')

const routesConfig = JSON.parse(readFileSync(join(output, '_routes.json'), 'utf8'))
assert.equal(routesConfig.version, 1)
assert.deepEqual(routesConfig.exclude, [])
assert(routesConfig.include.includes('/api/auth/*'), 'The Pages route allowlist must include authentication')

let routes
function findRoutes(node) {
  if (ts.isBinaryExpression(node) && node.left.getText(file) === 'routes' &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isArrayLiteralExpression(node.right)) {
    assert(!routes, 'Multiple generated routes tables')
    routes = node.right.elements
  }
  ts.forEachChild(node, findRoutes)
}
findRoutes(file)
assert(routes, 'Missing generated Pages routes')

function property(object, name) {
  assert(ts.isObjectLiteralExpression(object), 'Unexpected generated route or Worker declaration')
  return object.properties.find(entry => entry.name?.getText(file) === name)
}
function value(object, name) {
  const entry = property(object, name)
  assert(entry && ts.isPropertyAssignment(entry), `Missing generated ${name}`)
  return entry.initializer
}
function singleHandler(route, name) {
  const handlers = value(route, name)
  assert(ts.isArrayLiteralExpression(handlers) && handlers.elements.length === 1 &&
    ts.isIdentifier(handlers.elements[0]), `Unexpected generated ${name}`)
  return handlers.elements[0].text
}

const paths = new Map()
for (const route of routes) {
  const path = value(route, 'routePath')
  assert(ts.isStringLiteral(path) && !paths.has(path.text), 'Unexpected or duplicate route pattern')
  paths.set(path.text, route)
  const middleware = value(route, 'middlewares')
  assert(ts.isArrayLiteralExpression(middleware) && middleware.elements.length === Number(path.text === '/api'),
    'Unexpected middleware. Recheck the direct auth dispatch before packaging.')
}
const authPath = '/api/auth/:path*'
const expected = routesConfig.include.map(path => path === '/api/auth/*' ? authPath : path)
assert.deepEqual([...paths.keys()].sort(), [...expected, '/api'].sort(), 'Generated routes differ from the Pages allowlist')
assert(expected.every(path => path === authPath || /^\/api\/(?!auth(?:\/|$))[a-z\/-]+$/.test(path)),
  'Another route could overlap with the direct auth dispatch')
for (const [path, mountPath] of [[authPath, '/api/auth'], ['/api', '/api']]) {
  const route = paths.get(path)
  assert.equal(value(route, 'mountPath').text, mountPath, `Unexpected mount path for ${path}`)
  assert.equal(value(route, 'method').text, '', `Unexpected method constraint for ${path}`)
}
const auth = singleHandler(paths.get(authPath), 'modules')
const middleware = singleHandler(paths.get('/api'), 'middlewares')

const exports = file.statements.filter(ts.isExportDeclaration).flatMap(entry =>
  entry.exportClause && ts.isNamedExports(entry.exportClause) ? [...entry.exportClause.elements] : [])
const exportedWorker = exports.find(entry => entry.name.text === 'default')?.propertyName?.text
assert(exportedWorker, 'Missing default Pages Worker export')
const worker = file.statements.filter(ts.isVariableStatement).flatMap(entry => [...entry.declarationList.declarations])
  .find(entry => entry.name.getText(file) === exportedWorker)?.initializer
const fetch = worker && property(worker, 'fetch')
assert(fetch && ts.isMethodDeclaration(fetch) && fetch.body && fetch.parameters.length === 3, 'Unexpected Pages fetch dispatcher')
const [request, env] = fetch.parameters.map(parameter => parameter.name)
assert(ts.isIdentifier(request) && ts.isIdentifier(env), 'Unexpected Pages dispatcher parameters')
const offset = fetch.body.getStart(file) + 1
const direct = `
    if (${request.text}.method === 'GET' && new URL(${request.text}.url).pathname === '/api/auth/get-session') {
      const authTiming = {};
      return ${middleware}({
        request: ${request.text},
        authTiming,
        next: () => ${auth}({ request: ${request.text}, env: ${env.text}, authTiming }),
      });
    }`
writeFileSync(join(output, '_worker.js'), source.slice(0, offset) + direct + source.slice(offset), { flag: 'wx' })
