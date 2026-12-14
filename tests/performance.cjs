// Run locally with NODE_PATH pointing to playwright-core and a production build.
/* eslint-disable @typescript-eslint/no-require-imports */
const {chromium}=require('playwright-core')
const next=require('next')
const http=require('node:http')
const assert=require('node:assert/strict')
assert.ok(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.endsWith('.invalid'),
  'Use a build with a reserved .invalid fixture URL as described in PERFORMANCE_AUDIT.md')
const port=Number(process.env.BENCH_PORT||3198)
const base='http://127.0.0.1:'+port
const user={ id:'00000000-0000-4000-8000-000000000011', email:'fixture@example.invalid',role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{} }
const rows=Array.from({length:30},(_,i)=>({id:String(i),slug:'disco-'+i,name:'Disco '+i,artist:'Teste',price:50,stock:3,year:2025,genre:'Jazz',format:'LP',images:[],wholesale_only:false}))
let calls=0, requests=0, bytes=0, sidebar=0
const original=global.fetch
global.fetch=async (url,opts)=>{
 const u=new URL(url.url||url)
 if(u.origin===base)return original(url,opts)
 if(u.pathname==='/auth/v1/user')return Response.json(user)
 if(u.pathname.endsWith('/profiles'))return Response.json({name:'Teste',role:'customer'})
 if(u.pathname.endsWith('/wholesale_applications'))return Response.json([])
 if(!u.pathname.startsWith('/rest/v1/') || (opts?.method||url.method||'GET')!=='GET')throw Error('External request blocked')
 calls++
 const q=u.searchParams
 const data=u.pathname.endsWith('/performances')?(q.has('performance_date')?[]:[{id:'1',slug:'show',name:'Show',performance_date:'2020-01-01',audio_url:'/test.wav'}]):q.has('slug')?rows[0]:q.get('or')?.includes('is_featured')?[]:rows.slice(Number(q.get('offset')),Number(q.get('offset'))+Number(q.get('limit')||30))
 return Response.json(data,{headers:{'content-range':'0-23/30'}})
}
async function run(){
 const app=next({dev:false,hostname:'127.0.0.1',port})
 await app.prepare()
 const handle=app.getRequestHandler()
 const server=http.createServer((req,res)=>{
 if(req.url==='/test.wav'){
 const wav=Buffer.alloc(44+8000*135,128)
 Buffer.from('524946460000000057415645666d74201000000001000100401f0000401f0000010008006461746100000000','hex').copy(wav)
 wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40)
 res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':wav.length});return res.end(wav)
 }
 if(req.method!=='GET')return res.writeHead(405).end()
 return handle(req,res)
 }).listen(port,'127.0.0.1')
 if(process.env.MEASURE_HTTP){
   try{
     for (const path of ["/","/?genre=Jazz","/produtos/disco-0","/toda-terca-tem"]){
       const results=[]
       for(let i=0;i<6;i++){
         const start=performance.now(),prev=process.cpuUsage(),before=calls
         const response=await original(base+path)
         assert.equal(response.status,200)
         const body=await response.text()
         assert.ok(body.includes(path==="/toda-terca-tem"?"Show":"Disco 0"))
         const cpu=process.cpuUsage(prev)
         results.push([Math.round(performance.now()-start),(cpu.user+cpu.system)/1000,calls-before,Buffer.byteLength(body)])
       }
       console.log(path,JSON.stringify(results))
     }
   }finally{server.close();await app.close()}
   return
 }
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']})
 try{
 const p=await browser.newPage()
 p.setDefaultTimeout(8000)
 p.on('pageerror',e=>console.error(e.message.slice(0,140)))
 p.on('request',()=>requests++)
 p.on('requestfinished',async r=>{bytes+=(await r.sizes().catch(()=>null))?.responseBodySize||0})
 await p.route('**/*',r=>{
 const u=new URL(r.request().url())
 if(u.origin===base)return r.continue()
 if(u.pathname.endsWith('/products')){sidebar++;return r.fulfill({json:rows})}
 return r.abort()
 })
 const report=label=>console.log({label,calls,sidebar,requests,bytes})
 const cpu=process.cpuUsage()
 const start=Date.now()
 const response=await p.goto(base)
 assert.equal(response.status(),200)
 console.log('load ms',Date.now()-start,'process cpu us',process.cpuUsage(cpu))
 await p.waitForTimeout(3500)
 report('home')
 const idle=requests
 await p.waitForTimeout(Number(process.env.IDLE_MS||120000))
 console.log('idle requests',requests-idle)
 assert.equal(requests,idle)
 await p.locator('input[placeholder*="discos"]:visible').first().fill('Teste')
 await p.waitForURL('**/*search=Teste*')
 await p.waitForTimeout(900)
 report('search')
 await p.goto(base+'/?genre=Jazz&format=LP')
 await p.locator('a[href="/produtos/disco-23"]').first().waitFor()
 await p.waitForTimeout(2000)
 await p.locator('a[href="/produtos/disco-23"]').first().scrollIntoViewIfNeeded()
 await p.evaluate(()=>scrollTo(0,document.body.scrollHeight))
 await p.locator('a[href="/produtos/disco-29"]').first().waitFor({state:'attached'})
 report('filters + scroll')
 assert.equal(await p.locator('a[href="/produtos/disco-29"]').count(),1)
 await p.goto(base+'/produtos/disco-0')
 await p.getByRole('button',{name:/adicionar ao carrinho/i}).first().click({force:true})
 await p.waitForURL('**/carrinho')
 await p.goto(base+'/login')
 assert.ok(await p.locator('input[type=password]').count())
 report('product cart login')
 await p.goto(base+'/toda-terca-tem')
 await p.waitForTimeout(3000)
 await p.locator('button[aria-label^="Ouvir"]').first().evaluate(b=>b.click())
 await p.waitForFunction(()=>document.querySelector('audio').currentTime>0)
 await p.locator('a[href="/"]:visible').first().evaluate(a=>a.click())
 await p.waitForURL(base+'/')
 await p.waitForTimeout(3500)
 const active=requests
 await p.waitForTimeout(Number(process.env.IDLE_MS||120000))
 console.log('audio requests',requests-active,'seconds',await p.locator('audio').evaluate(a=>a.currentTime))
 report('end')
 assert.ok(await p.locator('audio').evaluate(a=>a.currentTime)>Number(process.env.IDLE_MS||120000)/1000)
 const before=calls
 const warm=await original(base)
 await warm.text()
 console.log('warm home queries',calls-before)
 const denied=await original(base+'/?genre=Jazz',{headers:{'user-agent':'ClaudeBot'}})
 assert.equal(denied.status,403)
 const admin=await original(base+'/admin',{redirect:'manual'})
 assert.equal(new URL(admin.headers.get('location'),base).pathname,'/login')
 console.log('crawler & anonymous admin checks OK')
 await p.route('**/auth/v1/token*',r=>r.fulfill({
   status:400,json:{error_code:'invalid_credentials',msg:'Teste local de login'},
 }))
 await p.goto(base+'/login')
 await p.waitForTimeout(1800)
 await p.fill('#email','fixture@example.invalid')
 await p.fill('#password','fixture')
 await p.locator('form:has(#password)').evaluate(f=>f.requestSubmit())
 await p.getByText('Teste local de login').waitFor()
 console.log('login rejection OK')
 const enc=data=>Buffer.from(JSON.stringify(data)).toString('base64url')
 const exp=Math.floor(Date.now()/1000)+3600
 const access_token=[enc({alg:'HS256',typ:'JWT'}),enc({exp,sub:user.id,role:user.role}),enc('local-fixture')].join('.')
 await p.route('**/auth/v1/token*',r=>r.fulfill({
   json:{access_token,token_type:'bearer',expires_in:3600,expires_at:exp,refresh_token:'local-fixture',user},
 }))
 await p.route('**/rest/v1/profiles*',r=>r.fulfill({json:{role:'customer'}}))
 await p.locator('form:has(#password)').evaluate(f=>f.requestSubmit())
 await p.waitForURL(base+'/')
 await p.locator('a[href="/minha-conta"]').first().waitFor({state:'attached'})
 console.log('fixture login OK')
 }finally{await browser.close();server.close();await app.close()}
}
run().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
