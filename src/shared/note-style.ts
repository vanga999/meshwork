// Only these canonical declarations may become editor or PDF styles.
const declaration = /^(?:(?:background-)?color:#[0-9a-f]{6}(?:[0-9a-f]{2})?|font-weight:bold|font-style:italic|text-decoration:(?:underline|line-through|underline line-through))$/
export function noteSpan(tag:string) {
  const value = /^<span style="([^"]+)">$/.exec(tag)?.[1]
  if (value && value.split(';').every(part=>declaration.test(part))) return value
}
