import { lookup } from 'node:dns/promises'
import { get as http } from 'node:http'
import { get as https } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'

export function publicAddress(address:string) {
  return ipaddr.process(address).range()==='unicast'
}

// Some system proxies map hostnames into 198.18.0.0/16. Only accept that
// DNS result for named HTTPS destinations with normal TLS hostname validation.
export function readingAddress(url:URL,answers:{address:string;family:number}[]) {
  const direct=answers.find(a=>publicAddress(a.address))
  if (direct) return direct
  const host=url.hostname.replace(/\.$/,'')
  if (url.protocol==='https:' && !isIP(host) && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)
      && !/(?:^|\.)(localhost|local|internal|lan|home|arpa)$/i.test(host)) {
    const proxy=answers.find(a=>a.family===4 && a.address.startsWith('198.18.'))
    if (proxy) return proxy
  }
  throw Error('Public websites only')
}

// Pin the validated DNS answer for each hop. No cookies, auth, or proxy credentials.
export async function fetchReading(raw:unknown) {
  if (typeof raw!=='string' || raw.length>8192) throw Error('Invalid URL')
  let url=new URL(raw)
  const signal=AbortSignal.timeout(18000)
  for (let hop=0;hop<5;hop++) {
    if (!['http:','https:'].includes(url.protocol) || url.port || url.username || url.password) throw Error('Invalid URL')
    const answers=await lookup(url.hostname.replace(/^\[|\]$/g,''),{all:true})
    const {address,family}=readingAddress(url,answers)
    const response=await new Promise<import('node:http').IncomingMessage>((resolve,reject)=>{
      const get=url.protocol==='https:' ? https : http
      get(url,{signal,agent:false,family,rejectUnauthorized:true,lookup:(_host,_opts,done)=>done(null,address,family),
        headers:{'User-Agent':'Meshwork/1.0','Accept-Encoding':'identity'}},resolve).on('error',reject)
    })
    const status=response.statusCode ?? 0
    if (status>=300 && status<400 && response.headers.location) {
      response.destroy()
      url=new URL(response.headers.location,url)
      continue
    }
    if (status!==200) { response.destroy(); throw Error('HTTP '+status) }
    const chunks:Buffer[]=[]
    let size=0
    for await (const chunk of response) {
      size+=chunk.length
      if (size>8*1024*1024) throw Error('Response exceeds 8 MB')
      chunks.push(chunk)
    }
    const charset=response.headers['content-type']?.match(/charset=["']?([\w-]+)/i)?.[1]
    return {url:url.href,text:new TextDecoder(charset).decode(Buffer.concat(chunks))}
  }
  throw Error('Too many redirects')
}
