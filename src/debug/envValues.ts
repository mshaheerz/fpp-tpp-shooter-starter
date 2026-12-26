import type { Option, Value } from './debugOptions'

const PREFIX = 'VITE_DEBUG_'
/** Turns the menu on, so it is no option in it. */
const SWITCH = `${PREFIX}MENU`

/** What the .env file sets for each option. Lines that make no sense are named in the console and left out. */
export function readEnv(options: Option[], env: Record<string, unknown> = import.meta.env): Map<string, Value> {
  const values = new Map<string, Value>()
  for (const [name, raw] of Object.entries(env)) {
    if (!name.startsWith(PREFIX) || name === SWITCH) continue
    const text = String(raw).trim()
    if (text === '') continue
    const option = options.find(({ key }) => PREFIX + key === name)
    const value = option && parse(option, text)
    if (!option) console.warn(`[debug] .env: there is no option called ${name}`)
    else if (value === undefined) console.warn(`[debug] .env: ${name} can't be "${text}". Use ${allowed(option)}.`)
    else values.set(option.key, value)
  }
  return values
}

/** Lines for the .env file. */
export function writeEnv(values: Map<string, Value>): string {
  // A # starts a comment there, so colours need quotes.
  const lines = [...values].map(([key, value]) => `${PREFIX}${key}=${String(value).includes('#') ? `"${value}"` : value}`)
  return [`${SWITCH}=true`, ...lines].join('\n') + '\n'
}

function parse(option: Option, text: string): Value | undefined {
  switch (option.kind) {
    case 'number': {
      const value = Number(text)
      return value >= option.min && value <= option.max ? value : undefined
    }
    case 'switch':
      return text === 'true' ? true : text === 'false' ? false : undefined
    case 'color':
      return /^#?[0-9a-f]{6}$/i.test(text) ? `#${text.replace('#', '').toLowerCase()}` : undefined
    case 'choice':
      return option.choices.find((choice) => choice.toLowerCase() === text.toLowerCase())
  }
}

function allowed(option: Option): string {
  switch (option.kind) {
    case 'number': return `a number from ${option.min} to ${option.max}`
    case 'switch': return 'true or false'
    case 'color': return 'a color such as "#ffcc88"'
    case 'choice': return option.choices.join(', ')
  }
}
