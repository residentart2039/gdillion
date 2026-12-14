import {dailyFor} from './schedule.mjs';
const reply=(data,status=200)=>Response.json(data,{status,headers:{
 'Cache-Control':'private, no-store, max-age=0',
 'X-Content-Type-Options':'nosniff',
 'Vary':'Origin'
}});
function validDay(day,now){
 if(typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day))return false;
 const stamp=Date.parse(day+'T00:00:00Z');
 // The same local date can start at UTC+14 and end at UTC-12. Allow an in-flight finish.
 return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===day&&
        now>=stamp-14*3600000&&now<stamp+37*3600000;
}
export function resultScore(day,choices){
 if(!Array.isArray(choices)||choices.length!==7)return null;
 const expected=dailyFor(day);
 let points=0;
 for(let j=0;j<7;j++){
  const c=expected[j],input=choices[j];
  if(!Array.isArray(input)||input.length!==2||input[0]!==c.id)return null;
  const k=input[1];
  if(!Number.isSafeInteger(k)||k< -1||k>=c.n)return null;
  if(k!==-1)points+=c.points?c.points[k]:Math.round(10+90*(k/Math.max(1,c.n-1))**.48)
 }
 return points
}
export function report(rows,score){
 const hist=new Array(20).fill(0);
 let players=0,below=0,equal=0,above=0,sum=0;
 for(const [points,n] of rows){
  if(!Number.isSafeInteger(points)||points<0||points>700||!Number.isSafeInteger(n)||n<=0)throw Error('Bad count');
  hist[Math.min(19,Math.floor(points/35))]+=n;players+=n;sum+=points*n;
  if(points<score)below+=n;else if(points>score)above+=n;else equal+=n
 }
 if(equal<1)throw Error('Missing result');
 return {score,players,below,tied:equal-1,rank:above+1,avg:Math.round(sum/players),hist,
  percent:players>1?Math.floor(100*below/(players-1)):null}
}
// A new irreversible player key per date. No submitted names or guessed text are stored.
async function dailyKey(day,key){
 const data=new TextEncoder().encode('gdillion.v1.'+day+'.'+key);
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
 return Array.from(digest.slice(0,16),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function handle(request,repository,account='',now=Date.now()){
 if(request.method!=='POST')return reply({error:'method'},405);
 const from=request.headers.get('origin');
 if(from&&from!==new URL(request.url).origin)return reply({error:'origin'},403);
 if(request.headers.get('sec-fetch-site')==='cross-site')return reply({error:'origin'},403);
 if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')return reply({error:'type'},415);
 if(Number(request.headers.get('content-length'))>2500)return reply({error:'size'},413);
 let input;
 try{const raw=await request.text();if(raw.length>2500)return reply({error:'size'},413);input=JSON.parse(raw)}catch{return reply({error:'body'},400)}
 if(!input||typeof input!=='object'||Array.isArray(input))return reply({error:'body'},400);
 const {day,player,choices,action}=input;
 if(!validDay(day,now))return reply({error:'date'},422);
 if(typeof player!=='string'||!/^[a-f0-9]{32}$/.test(player))return reply({error:'player'},422);
 if(action!=='submit'&&action!=='read')return reply({error:'action'},422);
 if(Object.hasOwn(input,'score')||Object.hasOwn(input,'total'))return reply({error:'total'},422);
 const points=action==='submit'?resultScore(day,choices):null;
 if(action==='submit'&&points===null)return reply({error:'rounds'},422);
 try{
  const key=await dailyKey(day,account?'user-'+account:'device-'+player);
  const data=await repository(day,key,points);
  if(!data)return reply({error:'unranked'},404);
  const out=report(data.rows,data.score);
  return reply({...out,day})
 }catch{return reply({error:'temporarily_unavailable'},503)}
}
