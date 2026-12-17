// Minimal Cloudflare D1 typings so the project type-checks without `wrangler types`.
interface D1Result<T = unknown> {
  results?: T[]
  success: boolean
  meta?: { last_row_id?: number; changes?: number }
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = unknown>(colName?: string): Promise<T | null>
  all<T = unknown>(): Promise<D1Result<T>>
  run<T = unknown>(): Promise<D1Result<T>>
}

interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>
  exec(query: string): Promise<unknown>
}

declare module '*.css' {
  const css: string
  export default css
}
