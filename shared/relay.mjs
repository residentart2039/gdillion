import {validateNickname,nameKey} from './names.mjs';
import prompts from './relay-bank.mjs';
const pick=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n;
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode=()=>Array.from({length:6},()=>alphabet[pick(alphabet.length)]).join('');
const normalize=s=>/^#\d+$/.test(s.trim())?s.trim():s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const TTL=2*60*60*1000;
const names=['Iris','Nova','Orbit','Ember','Pixel','Frost'];
const errors={language:'Please choose a different name. Keep it clean.',room:'That room is closed or the code is incorrect.',full:'This room is full.',nickname:'Use up to 14 letters, numbers, spaces, dashes or underscores.',taken:'That nickname is taken in this room. Pick another.',options:'Choose a room type and 2–6 seats.',started:'This match has already started.',player:'Rejoin this room to play.',owner:'Only the host can start.',count:'Invite at least one more player.',wait:'This turn has already moved on.',input:'Check your answer and try again.',data:'Invalid request.',busy:'Room is busy. Try again.'};
const out=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const problem=(code,status=400)=>out({error:errors[code],code},status);
const isTaken=(ps,n)=>ps.some(p=>nameKey(p.name)===nameKey(n));
function newPlayer(id,ps,nickname){
 const icon=names.findIndex((_,i)=>!ps.some(p=>p.icon===i));
 const name=nickname||names.find(n=>!isTaken(ps,n));
 return {id,icon,name,lives:2,passes:0}
}
// Only an active host can keep a listed lobby visible. A code can still
// re-open a quiet room until expiry. Never serialize seat IDs in responses.
async function directory(db,now,scope){
 const {rows}=await db.query(`SELECT code, state FROM gdillion_rooms
  WHERE scope=$1 AND expires>$2 AND state->>'visibility'='listed'
    AND state->>'phase'='lobby' AND (state->>'seen')::bigint>$3
    AND jsonb_array_length(state->'players')<(state->>'capacity')::integer
  ORDER BY (state->>'created')::bigint DESC LIMIT 40`,[scope,now,now-120000]);
 const rooms=[];
 for(const {code,state:s} of rows){
  const host=s.players.find(p=>p.id===s.host);
  if(host&&!validateNickname(host.name).error)rooms.push({code,host:host.name,icon:host.icon,count:s.players.length,capacity:s.capacity})
 }
 return out({rooms})
}
function nextPrompt(s){
 if(!s.deck.length){
   s.deck=prompts.map((_,i)=>i);
   for(let k=s.deck.length-1;k>0;k--){const j=pick(k+1);[s.deck[k],s.deck[j]]=[s.deck[j],s.deck[k]]}
   if(s.deck.at(-1)===s.index)s.deck.reverse()
 }
 s.index=s.deck.pop();s.turn++
}
function nextPlayer(s){
 let i=s.holder;for(let k=0;k<s.players.length;k++){
  i=(i+1)%s.players.length;if(s.players[i].lives>0){s.holder=i;return}
 }
}
function endCheck(s){
 const live=s.players.filter(p=>p.lives>0);
 if(live.length>1)return false;
 s.phase='over';s.winner=live[0]?.name||'';s.end=0;s.turn++;return true
}
function beginFuse(s,now){
 s.round++;s.begins=now+2300;s.end=s.begins+Math.max(11000,21000-s.round*1000);nextPrompt(s)
}
function settle(s,now){
 let changed=false;
 while(s.phase==='playing'&&s.end<=now){
  changed=true;const p=s.players[s.holder];p.lives--;
  s.event=p.name+(p.lives?' lost a life':' is out')+' · '+prompts[s.index].sample+' worked.';
  if(endCheck(s))break;
  nextPlayer(s);beginFuse(s,s.end)
 }
 return changed
}
function snapshot(s,key,now,feedback){
 const me=s.players.findIndex(p=>p.id===key),q=prompts[s.index];
 return out({capacity:s.capacity||6,visibility:s.visibility||'private',code:s.code,rev:s.rev,me,now,phase:s.phase,turn:s.turn,round:s.round,holder:s.holder,
  begins:s.begins,end:s.end,winner:s.winner,event:s.event,feedback,host:s.players.findIndex(p=>p.id===s.host),
  players:s.players.map(({name,icon,lives,passes,quit})=>({name,icon,lives,passes,quit:!!quit})),
  ...(s.phase==='playing'&&now>=s.begins?{question:q.q,topic:q.topic}:{})})
}
export async function relay(req,db,clock=Date.now,scope="local"){
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return problem('data',415);
 if(req.headers.get('sec-fetch-site')==='cross-site')return problem('data',403);
 let b;
 try{const t=await req.text();if(t.length>1100)return problem('data',413);b=JSON.parse(t)}catch{return problem('data')}
 if(!b||typeof b.player!=='string'||!/^[a-f0-9]{32}$/.test(b.player))return problem('data');
 const {action,player:key,code}=b;
 if(action==='list')return directory(db,clock(),scope);
 const {name:nickname,error}=validateNickname(b.nickname);
 if(['create','join','rename'].includes(action)&&error)return problem(error);
 if(action==='rename'&&!nickname)return problem('nickname');
 if(!['create','join','rename','start','pass','sync','leave','rematch'].includes(action))return problem('data');
 if(action!=='create'&&(typeof code!=='string'||!/^[A-Z2-9]{6}$/.test(code)))return problem('room',404);
 if(action==='pass'&&(typeof b.answer!=='string'||b.answer.length>110||!b.answer.trim()))return problem('input');
 if(action==='create'){
  const {capacity=6,visibility='private'}=b;
  if(!Number.isInteger(capacity)||capacity<2||capacity>6||!['private','listed'].includes(visibility))return problem('options');
  const now=clock();await db.query('DELETE FROM gdillion_rooms WHERE scope=$1 AND expires <= $2',[scope,now]);
  for(let i=0;i<5;i++){
   const s={code:makeCode(),host:key,rev:1,capacity,visibility,created:now,seen:now,players:[newPlayer(key,[],nickname)],phase:'lobby',turn:0,round:0,holder:0,end:0,begins:0,deck:[],index:-1,event:''};
   const saved=await db.query(`INSERT INTO gdillion_rooms (scope,code,revision,state,expires)
    VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT (scope,code) DO NOTHING RETURNING revision`,
    [scope,s.code,s.rev,JSON.stringify(s),now+TTL]);
   if(saved.rows.length)return snapshot(s,key,now)
  }
  return problem('busy',409)
 }
 for(let attempt=0;attempt<6;attempt++){
  const now=clock();
  const result=await db.query('SELECT state FROM gdillion_rooms WHERE scope=$1 AND code=$2 AND expires>$3',[scope,code,now]);
  const s=result.rows[0]?.state;
  if(!s)return problem('room',404);
  const rev=s.rev;
  const me=s.players.findIndex(p=>p.id===key&&!p.quit);
  let changed=false,feedback='';
  if(me<0){
   if(action!=='join')return problem('player',403);
   if(s.phase!=='lobby')return problem('started',409);
   if(s.players.length>=(s.capacity||6))return problem('full',409);
   if(nickname&&isTaken(s.players,nickname))return problem('taken',409);
   s.players.push(newPlayer(key,s.players,nickname));changed=true
  }else{
   changed=settle(s,now);
   if(action==='rename'){
    if(s.phase!=='lobby')return problem('started',409);
    if(isTaken(s.players.filter((_,i)=>i!==me),nickname))return problem('taken',409);
    if(s.players[me].name!==nickname){s.players[me].name=nickname;changed=true}
   }else if(action==='leave'){
    if(s.phase==='lobby')s.players.splice(me,1);
    else{
     const leaving=s.players[me];leaving.lives=0;leaving.quit=true;
     if(s.phase==='playing')s.event=leaving.name+' left the match.';
     if(s.phase==='playing'&&!endCheck(s)&&me===s.holder){nextPlayer(s);nextPrompt(s)}
    }
    if(s.host===key)s.host=s.players.find(p=>!p.quit)?.id||'';
    changed=true
   }else if(action==='start'||action==='rematch'){
    if(s.host!==key)return problem('owner',403);
    if(action==='start'&&s.phase==='lobby'){
     if(s.players.length<2)return problem('count',409);
     s.phase='playing';s.holder=0;s.event='';beginFuse(s,now);changed=true
    }else if(action==='rematch'&&s.phase==='over'){
     s.players=s.players.filter(p=>!p.quit).map(p=>({...p,lives:2,passes:0}));
     Object.assign(s,{seen:now,round:0,winner:'',phase:'lobby',event:'',holder:0,begins:0,end:0});s.turn++;changed=true
    }
   }else if(action==='pass'){
    if(s.phase!=='playing'||s.holder!==me||s.turn!==b.turn||now<s.begins)feedback='wait';
    else if(!prompts[s.index].answers.includes(normalize(b.answer)))feedback='miss';
    else{
     const p=s.players[me];p.passes++;nextPlayer(s);s.event=p.name+' passed to '+s.players[s.holder].name+'.';
     nextPrompt(s);changed=true;feedback='hit'
    }
   }
  }
  if(s.visibility==='listed'&&s.phase==='lobby'&&key===s.host&&now-s.seen>=30000){
   s.seen=now;changed=true
  }
  if(changed){
   s.rev++;
   // Guard with the revision so simultaneous passes cannot both consume a turn.
   const saved=s.host?
    await db.query(`UPDATE gdillion_rooms SET revision=$1,state=$2::jsonb,expires=$3
      WHERE scope=$4 AND code=$5 AND revision=$6 RETURNING revision`,
      [s.rev,JSON.stringify(s),now+TTL,scope,code,rev]):
    await db.query('DELETE FROM gdillion_rooms WHERE scope=$1 AND code=$2 AND revision=$3 RETURNING revision',[scope,code,rev]);
   if(!saved.rows.length)continue
  }
  if(action==='leave')return out({left:true});
  return snapshot(s,key,now,feedback)
 }
 return problem('busy',409)
}
