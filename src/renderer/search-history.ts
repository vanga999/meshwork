const historyKey = (root:string) => 'meshwork.search-history:'+root

export function recentSearches(root:string):string[] {
  try {
    const saved:unknown = JSON.parse(localStorage.getItem(historyKey(root)) ?? '[]')
    return Array.isArray(saved) ? saved.filter(term=>typeof term==='string' && term.trim()).slice(0,10) : []
  } catch { return [] }
}

export function rememberSearch(root:string,search:string) {
  const term = search.trim()
  if (!term) return
  const others = recentSearches(root).filter(item=>item.toLowerCase()!==term.toLowerCase())
  try { localStorage.setItem(historyKey(root),JSON.stringify([term,...others.slice(0,9)])) }
  catch { /* Search still works if local storage is unavailable or full. */ }
}

export function clearSearches(root:string) {
  localStorage.removeItem(historyKey(root))
}
