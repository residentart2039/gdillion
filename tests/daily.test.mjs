import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {getStore} from '@netlify/blobs';
import {BlobsServer} from '@netlify/blobs/server';
import {dailyFor} from '../shared/schedule.mjs';
import {handle,resultScore,report} from '../shared/score.mjs';
import {blobRepository} from '../shared/store.mjs';
import endpoint,{config} from '../netlify/functions/daily/index.mjs';
const day='2026-12-14',now=Date.parse(day+'T21:53:00Z'),low=dailyFor(day).map(c=>[c.id,0]),skip=low.map(([id])=>[id,-1]),high=dailyFor(day).map(c=>[c.id,c.n-1]);
const req=(n,choices,extra={})=>new Request('https://game.example/api/daily',{method:'POST',headers:{'Content-Type':'application/json','origin':'https://game.example'},body:JSON.stringify({day,player:n.toString(16).padStart(32,'0'),choices,action:choices?'submit':'read',...extra})});
const call=async(db,n,a,extra)=>{const res=await handle(req(n,a,extra),db,'',now);const x=await res.json();assert.equal(res.status,200,JSON.stringify(x));return x};
test('only valid daily choices, with range and date checks',async()=>{
 assert.equal(config.path,'/api/daily');assert.equal(typeof endpoint,'function');
 assert.equal(resultScore(day,skip),0);assert.equal(resultScore(day,high),700);
 assert.equal(resultScore(day,low.slice(1)),null);
 for(const wrong of [{choices:[]},{score:700},{choices:low.map(([id])=>[id,999999])},{choices:[...high].reverse()},{day:'2026-01-01'},{day:'2026-02-30'},{day:'2027-02-09'},{player:'bad'}]){
  assert.equal((await handle(req(4,low,wrong),null,'',now)).status,422)
 }
});
test('exact ranks, ties, percentiles and endpoints',()=>{
 const m=new Map([[0,1],[35,2],[700,2]]);
 const r=report(m,35);
 assert.equal(r.tied,1);assert.equal(r.rank,3);assert.equal(r.percent,25);
 assert.equal(r.hist.length,20);assert.equal(r.hist[0],1);assert.equal(r.hist[19],2);assert.equal(r.avg,294);
 assert.equal(report(m,0).percent,0);assert.equal(report(m,700).percent,75)
});
test('Netlify Blobs SDK persists results, handles ties, first scores, retries and isolates previews',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'gdillion-unit-'));
 const server=new BlobsServer({directory,token:'unit',logger:()=>{}});
 const {port}=await server.start();
 t.after(async()=>{await server.stop();await rm(directory,{recursive:true,force:true})});
 const addr='http://127.0.0.1:'+port;
 const store=getStore({name:'gdillion-daily-v1',siteID:'gd-unit',token:'unit',edgeURL:addr,uncachedEdgeURL:addr,consistency:'strong'});
 const db=blobRepository(store);
 assert.equal((await handle(req(1),db,'',now)).status,404);
 const a=await call(db,1,skip);assert.equal(a.players,1);assert.equal(a.percent,null);
 const b=await call(db,2,low);assert.equal(b.players,2);assert.equal(b.percent,100);
 const c=await call(db,3,high);assert.equal(c.hist[19],1);assert.equal(c.rank,1);
 const retry=await call(db,1,high);assert.equal(retry.players,3);assert.equal(retry.score,0);
 const reread=await call(blobRepository(store),2);assert.equal(reread.rank,2);assert.equal(reread.percent,50);
 const tie=await call(db,4,low);assert.equal(tie.tied,1);assert.equal(tie.percent,33);
 const preview=await call(blobRepository(store,'preview'),4,skip);assert.equal(preview.players,1);
 assert.deepEqual(Object.keys(tie).sort(),['avg','below','day','hist','percent','players','rank','score','tied'])
});
test('simultaneous writes retry and retain first finish for each key',async()=>{
 let version=0,copy;
 const storage={async getWithMetadata(){return copy?{data:structuredClone(copy),etag:''+version}:null},
 async setJSON(k,d,cond){if(copy?cond.onlyIfMatch!==''+version:!cond.onlyIfNew)return {modified:false};copy=structuredClone(d);version++;return {modified:true}}};
 const db=blobRepository(storage);
 await Promise.all(Array.from({length:15},(_,i)=>call(db,i%7,low)));
 const out=await call(db,1);assert.equal(out.players,7);assert.equal(out.tied,6);assert.equal(out.rank,1);assert.equal(out.percent,0)
})
test('full Netlify Function shares scores between live deploys and keeps deploy previews separate',async t=>{
 const {setEnvironmentContext}=await import('@netlify/blobs');
 const directory=await mkdtemp(join(tmpdir(),'gdillion-handler-'));
 const server=new BlobsServer({directory,token:'unit',logger:()=>{}});
 const {port}=await server.start();
 const addr='http://127.0.0.1:'+port;
 const saved=process.env.NETLIFY_BLOBS_CONTEXT,real=Date.now;
 t.after(async()=>{
  Date.now=real;
  if(saved===undefined)delete process.env.NETLIFY_BLOBS_CONTEXT;
  else process.env.NETLIFY_BLOBS_CONTEXT=saved;
  await server.stop();await rm(directory,{recursive:true,force:true})
 });
 Date.now=()=>now;
 setEnvironmentContext({siteID:'game-test',token:'unit',edgeURL:addr,uncachedEdgeURL:addr});
 const checkReady=async()=>{
   const response=await endpoint(new Request('https://game.example/api/daily?health=1'),{deploy:{context:'production'}});
   assert.equal(response.status,200);
   assert.deepEqual(await response.json(),{standings:'ready'});
   assert.equal(response.headers.get('cache-control'),'no-store')
 };
 await checkReady();
 const submit=async(n,a,context,id)=>{
   const res=await endpoint(req(n,a),{deploy:{context,id}});
   const out=await res.json();assert.equal(res.status,200,JSON.stringify(out));return out
 };
 assert.equal((await submit(71,high,'deploy-preview','dev')).players,1);
 assert.equal((await submit(91,skip,'production','first')).players,1);
 await checkReady();
 const second=await submit(11,low,'production','update');
 assert.equal(second.players,2);assert.equal(second.percent,100);
 const original=await submit(91,high,'production','update');
 assert.equal(original.score,0);assert.equal(original.rank,2);assert.equal(original.players,2);
 assert.equal((await submit(71,undefined,'deploy-preview','dev')).players,1)
});
