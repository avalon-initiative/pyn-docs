// The one word of a display heading that gets the bitten effect (.pyn-bite in theme/pyn.css).
const WORDS = [/\bconflicts?\b/i, /\block(?:s|ed|ing)?\b/i, /\bmerg(?:e|es|ed|ing)\b/i]

export function splitBite(text: string): [before: string, word: string, after: string] | null {
  for (const word of WORDS) {
    const m = word.exec(text)
    if (m) return [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)]
  }
  return null
}
