// Rich paste wraps each styled run on a single line. Keep the original text literal.
export function previewText(text: string) {
  return text.replace(/<span style="[^"\r\n]+">(.*?)<\/span>/g, '$1')
}

export function noteText(body: string) {
  return previewText(
    body.replace(/!\[Image\]\((?:\.\.\/)*assets\/image-[a-f0-9-]+\.png\)/g,'[Image]')
      .replace(/ <!--mw:.*?-->/g,'')
      .replace(/\[!\[Drawing\]\(assets\/[\da-f-]+\.excalidraw\.png\)\]\(assets\/[\da-f-]+\.excalidraw\)/g,'[Drawing]')
  )
}

export function noteSummary(body: string) {
  return noteText(body.replace(/^# .*\n/, '')).trim().slice(0,100)
}
