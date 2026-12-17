import type { Context } from 'hono'
import type { AppEnv } from './auth'

export function ok<T>(c: Context<AppEnv>, data: T, status: 200 | 201 | 202 = 200) {
  return c.json({ ...(data as object), request_id: c.get('requestId') }, status)
}

export function problem(
  c: Context<AppEnv>,
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
) {
  return c.json(
    {
      error: { code, message, ...(extra ?? {}) },
      code,
      title: message,
      status,
      request_id: c.get('requestId'),
    },
    status as any,
  )
}

export async function readJson<T = Record<string, any>>(c: Context<AppEnv>): Promise<T> {
  try {
    return (await c.req.json()) as T
  } catch {
    return {} as T
  }
}

export const isStr = (v: unknown, min = 1, max = 10000): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max

export function clean(s: unknown, max = 2000): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

export function cleanMultiline(s: unknown, max = 20000): string {
  return typeof s === 'string' ? s.replace(/\r\n/g, '\n').trim().slice(0, max) : ''
}

export function clampInt(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10)
  if (Number.isNaN(n)) return fallback
  return Math.min(hi, Math.max(lo, Math.round(n)))
}

export function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
}
