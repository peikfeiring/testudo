// A whole number as a game page writes it: wrapped in direction marks, with a
// typographic minus and with separators between thousands.
export function whole(text: string | null | undefined) {
  const digits = (text ?? '').replace(/−/g, '-').replace(/[^\d-]/g, '')
  if (!/^-?\d+$/.test(digits)) throw new Error('a number is missing')
  return Number(digits)
}
