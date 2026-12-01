import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

// Lock: fonts are self-hosted. next/font/google downloads at build time and broke
// three Vercel builds on 01.12.2026 when the download from Google failed.
const APP = join(__dirname, '..')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (name === 'node_modules' || name.startsWith('.')) return []
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

it('no app code imports next/font/google', () => {
  const offenders = sources(APP).filter(file => /from ['"]next\/font\/google['"]/.test(readFileSync(file, 'utf8')))
  expect(offenders).toEqual([])
})

it('every localFont source file exists in app/fonts', () => {
  const referenced = sources(APP).flatMap(file =>
    [...readFileSync(file, 'utf8').matchAll(/src:\s*['"]([^'"]*fonts\/[^'"]+\.woff2)['"]/g)].map(m => join(file, '..', m[1])))
  expect(referenced.length).toBeGreaterThanOrEqual(9)
  for (const path of referenced) expect(statSync(path).size).toBeGreaterThan(10_000)
})

it('every Archivo face declares its width range, so font-stretch keeps working', () => {
  const files = sources(APP).filter(file => readFileSync(file, 'utf8').includes("archivo-variable.woff2'"))
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    expect(text.split("archivo-variable.woff2'").length - 1).toBe(text.split("value: '62% 125%'").length - 1)
  }
  expect(files.length).toBe(3)
})
