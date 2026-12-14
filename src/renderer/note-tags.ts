export function tagCounts(entries:{tags:string[]}[]) {
  const counts=new Map<string,number>()
  for (const entry of entries) for (const tag of entry.tags) counts.set(tag,(counts.get(tag)??0)+1)
  return [...counts].sort(([a],[b])=>a.localeCompare(b))
}
