import type { AnyD1Database } from 'drizzle-orm/d1'
import { measureD1 } from './request-timing'

type Statement = ReturnType<AnyD1Database['prepare']>

export function observedAccountsDb(database: AnyD1Database): AnyD1Database {
  const prepared = new WeakMap<Statement, Statement>()
  function wrap(statement: Statement): Statement {
    const wrapped = new Proxy(statement, {
      get(target, key) {
        if (key === 'bind') return (...args: unknown[]) => wrap(target.bind(...args))
        if (key === 'all' || key === 'first' || key === 'raw' || key === 'run') {
          return (...args: unknown[]) => measureD1(1, () => Reflect.apply(target[key], target, args))
        }
        return Reflect.get(target, key, target)
      },
    })
    prepared.set(wrapped, statement)
    return wrapped
  }
  return new Proxy(database, {
    get(target, key) {
      if (key === 'prepare') return (sql: string) => wrap(target.prepare(sql))
      if (key === 'batch') return (statements: Statement[]) =>
        measureD1(statements.length, () => target.batch(statements.map(statement => prepared.get(statement) ?? statement)))
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
