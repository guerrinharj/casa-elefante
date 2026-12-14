/* eslint-disable @typescript-eslint/no-require-imports */
const {chromium}=require('playwright-core')
const fs=require('node:fs')
const assert=require('node:assert/strict')
async function compare(){
 const browser=await chromium.launch({channel:'chrome'})
 try{
 const page=await browser.newPage()
 for(const name of fs.readdirSync("app/fonts").filter(x=>x.endsWith('.woff2'))){
 const files=[name.replace('.woff2',name.startsWith('GillSans')?'.otf':'.ttf'),name]
 const result=await page.evaluate(async pair=>{
 const canvas=document.createElement('canvas')
 canvas.width=1500
 canvas.height=120
 const ctx=canvas.getContext('2d')
 const snapshots=[]
 for(const [i,data] of pair.entries()){
 const face=new FontFace('Test'+i,Uint8Array.from(atob(data),x=>x.charCodeAt(0)))
 await face.load()
 document.fonts.add(face)
 ctx.clearRect(0,0,1500,120)
 ctx.font='48px Test'+i
 ctx.fillText('Casa Elefante Áé 123 R$ TODA TERÇA TEM',0,70)
 snapshots.push(canvas.toDataURL())
 }
 return snapshots[0]===snapshots[1]
 },files.map(x=>fs.readFileSync('app/fonts/'+x).toString('base64')))
 console.log(name,result)
 assert.ok(result)
 }
 }finally{await browser.close()}
}
compare()
