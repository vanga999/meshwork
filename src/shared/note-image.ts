export const maxImageBytes=20*1024*1024
export const imagePath=/^assets\/image-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.png$/

const prefix=(note:string)=>'../'.repeat(note.split('/').length-1)

export function imageHref(note:string,path:string) {
  return prefix(note)+path
}

export function imageAsset(note:string,href:string) {
  const base=prefix(note)
  const path=href.slice(base.length)
  if (href.startsWith(base) && imagePath.test(path)) return path
}

export function relocateImages(body:string,source:string,target:string) {
  return body.replace(/(!\[[^\]\n]*\]\()((?:\.\.\/)*assets\/image-[a-f0-9-]+\.png)\)/g,(match,start,href)=>{
    const path=imageAsset(source,href)
    return path ? start+imageHref(target,path)+')' : match
  })
}
