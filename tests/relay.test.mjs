import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {before,after,beforeEach} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createRoomHandler} from '../shared/room-handler.mjs';
import handler,{config} from '../netlify/functions/relay/index.mjs';
import prompts from '../shared/relay-bank.mjs';
const db=new PGlite();
before(async()=>await db.exec(readFileSync('netlify/database/migrations/20261214000001_gdillion_rooms.sql','utf8')));
beforeEach(async()=>await db.exec('TRUNCATE gdillion_rooms'));
after(async()=>await db.close());
function harness(){
 let now=1000000,code='';
 const endpoint=createRoomHandler(()=>db,()=>now);
 const token=i=>i.toString(16).padStart(32,'0');
 const call=async(i,action,extra={})=>{
  const req=new Request('https://test.example/api/relay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,player:token(i),code,...extra})});
  const res=await endpoint(req,{deploy:{context:"production"}});const result=await res.json();
  if(action==='create')code=result.code;
  if(!result.error){assert(!JSON.stringify(result).includes(token(1)));assert(!result.deck);assert(!result.answers)}
  return result
 };
 return {call,at:x=>now=x,inc:x=>now+=x}
}
test('two clients, round clock, concurrent pass, wrong answer, stale control, loss, rematch',async()=>{
 const {call,at,inc}=harness();const r=await call(1,'create');
 assert.equal(r.host,0);assert.equal((await call(1,'start')).code,'count');
 assert.equal((await call(2,'join')).me,1);assert.equal((await call(2,'start')).code,'owner');
 let s=await call(1,'start');assert.equal(s.phase,'playing');at(s.begins+1);
 assert.equal((await call(3,'join')).code,'started');s=await call(2,'sync');
 const turn=s.turn,answer=prompts.find(q=>q.q===s.question).sample;
 assert.equal((await call(2,'pass',{turn,answer})).feedback,'wait');
 assert.equal((await call(1,'pass',{turn,answer:'xx wrong answer'})).feedback,'miss');
 const passes=await Promise.all([call(1,'pass',{turn,answer}),call(1,'pass',{turn,answer})]);
 assert.equal(passes.filter(x=>x.feedback==='hit').length,1);
 let view=await call(2,'sync');assert.equal(view.players[0].passes,1);assert.equal(view.holder,1);assert.equal(view.end,s.end);
 at(view.end);view=await call(1,'sync');assert.equal(view.players[1].lives,1);
 inc(100000);view=await call(2,'sync');assert.equal(view.winner,view.players[0].name);
 assert.equal((await call(1,'rematch')).phase,'lobby');assert.equal((await call(2,'sync')).players[1].lives,2);
});
test('capacity, duplicate joins, host leaves, active disconnect, expiry',async()=>{
 const {call,inc}=harness();await call(1,'create');await Promise.all([2,3,4,5,6].map(i=>call(i,'join')));
 assert.equal((await call(3,'join')).players.length,6);
 assert.equal((await call(7,'join')).code,'full');await call(1,'leave');
 assert.equal((await call(2,'sync')).host,0);await call(2,'start');await call(2,'leave');
 const state=await call(3,'sync');assert.equal(state.host,1);assert.equal(state.holder,1);
 inc(7200001);assert.equal((await call(3,'sync')).code,'room')
});
test('all prompts have valid examples, no public answer keys',()=>{
 for(const q of prompts){const n=q.sample.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');assert(q.answers.includes(n),q.q)}
});
test('leaving mid-match awards the win, then the lobby can welcome a new player',async()=>{
 const {call}=harness();
 await call(1,'create');await call(2,'join');await call(1,'start');
 await call(2,'leave');
 let s=await call(1,'sync');
 assert.equal(s.phase,'over');assert.equal(s.winner,s.players[0].name);
 assert.equal(s.event,s.players[1].name+' left the match.');
 s=await call(1,'rematch');assert.equal(s.players.length,1);
 assert.equal((await call(1,'start')).code,'count');
 assert.equal((await call(3,'join')).players.length,2);
 assert.equal((await call(1,'start')).phase,'playing')
});
test('a private room stays hidden and its code works with a room-specific player limit',async()=>{
 const {call}=harness();
 const s=await call(1,'create',{nickname:'  Star    Fox ',capacity:2});
 assert.equal(s.visibility,'private');assert.equal(s.players[0].name,'Star Fox');
 assert.deepEqual((await call(2,'list')).rooms,[]);
 assert.equal((await call(2,'join',{nickname:'Star fox'})).code,'taken');
 assert.equal((await call(2,'join',{nickname:'Nova'})).players.length,2);
 assert.equal((await call(3,'join')).code,'full');
 assert.equal((await call(1,'start')).phase,'playing')
});
test('listed rooms expose only lobby data, hide when full or playing and return after a rematch',async()=>{
 const {call}=harness();
 const {code}=await call(1,'create',{visibility:'listed',capacity:3,nickname:'Breeze'});
 const view=()=>call(5,'list').then(d=>d.rooms);
 assert.deepEqual(await view(),[{host:'Breeze',code,icon:0,count:1,capacity:3}]);
 await Promise.all([2,3,4].map(i=>call(i,'join')));
 assert.equal((await call(1,'sync')).players.length,3);assert.deepEqual(await view(),[]);
 await call(2,'leave');assert.equal((await view())[0].count,2);
 await call(1,'start');assert.deepEqual(await view(),[]);
 await call(3,'leave');await call(4,'leave');await call(1,'rematch');
 assert.equal((await view()).length,1);await call(1,'leave');assert.deepEqual(await view(),[])
});
test('idle hosts disappear from Browse and a present host can bring the lobby back',async()=>{
 const {call,inc}=harness();
 await call(1,'create',{visibility:'listed'});await call(2,'join');
 inc(121000);await call(2,'sync');assert.equal((await call(3,'list')).rooms.length,0);
 await call(1,'sync');assert.equal((await call(3,'list')).rooms.length,1);
 await call(1,'leave');assert.equal((await call(3,'list')).rooms[0].host,'Nova')
});
test('server validates nickname, capacity and visibility',async()=>{
 const {call}=harness();
 for(const capacity of [1,7,2.2,'2'])assert.equal((await call(1,'create',{capacity})).code,'options');
 assert.equal((await call(1,'create',{visibility:'secret'})).code,'options');
 for(const nickname of ['<b>','-----------------','123456789012345','*',2])assert.equal((await call(1,'create',{nickname})).code,'nickname')
});
test('server rejects abusive names during creation, join and lobby edits',async()=>{
 const {call}=harness();
 const hidden=['fUcK','S_H-I T','s h ! t','fuuuck','ѕh1t','shít','ＦＵＣＫ','phuck','sh\u200bit','B1TCH','s h i t','shhh1t','F_U_C_K','A55hole','xxfucKxx','S H 1 T','fυсκ','F U C K 1 2 3','b-1-t-c-h'];
 for(const nickname of hidden){
  const res=await call(1,'create',{nickname,visibility:'listed'});
  assert(['nickname','language'].includes(res.code),nickname);
 }
 assert.equal((await call(5,'list')).rooms.length,0);
 const s=await call(1,'create',{nickname:'Violet',visibility:'listed'});
 for(const nickname of hidden){
   assert.ok((await call(2,'join',{nickname})).error,nickname);
   assert.ok((await call(1,'rename',{nickname})).error,nickname)
 }
 const current=await call(1,'sync');
 assert.equal(current.rev,s.rev);assert.equal(current.players.length,1);
 assert.equal(current.players[0].name,'Violet');assert.equal((await call(5,'list')).rooms[0].host,'Violet')
});
test('Unicode, ordinary game names and words containing short fragments remain usable',async()=>{
 const {call}=harness();
 for(const nickname of ['Classic','Grasshopper','Assistant','Cygnus','Blue_Wave','Ｃｕｂｅ','Étoile 4','Flame-9','DashMaster','Assassin','Orbit','Titan','夜空','Grief','Bloodbath','Stereo Madness','SpaceUK','Tidal Wave','Sonic Wave','Nine Circles']){
  const result=await call(1,'create',{nickname});
  assert(!result.error,nickname);assert.equal(result.players[0].name,nickname.normalize('NFKC'));
  await call(1,'leave')
 }
});
test('only a player can rename their own seat before start and updates propagate to Browse',async()=>{
 const {call}=harness();
 await call(1,'create',{nickname:'Spark',visibility:'listed'});
 await call(2,'join',{nickname:'Comet'});
 assert.equal((await call(3,'rename',{nickname:'Other'})).code,'player');
 for(const nickname of ['comet','Cómét','C o m e t','C-O-M-E-T','сomet']){
   assert.equal((await call(1,'rename',{nickname})).code,'taken',nickname)
 }
 assert.equal((await call(2,'rename',{nickname:' '})).code,'nickname');
 const r=await call(1,'rename',{nickname:'Dash 19',target:1});
 assert.deepEqual(r.players.map(p=>p.name),['Dash 19','Comet']);
 assert.equal((await call(2,'sync')).players[0].name,'Dash 19');
 assert.equal((await call(3,'list')).rooms[0].host,'Dash 19');
 await call(1,'start');assert.equal((await call(1,'rename',{nickname:'Other'})).code,'started')
});

test('the room function isolates production and previews, and reports unavailable storage',async()=>{
 assert.equal(typeof handler,'function');assert.equal(config.path,'/api/relay');
 const service=createRoomHandler(()=>db);
 const check=new Request('https://game.example/api/relay?health=1');
 const empty=createRoomHandler(()=>{throw new Error('unavailable')});
 assert.equal((await empty(check)).status,503);
 assert.deepEqual(await (await service(check)).json(),{rooms:'ready'});
 const run=async(mode,action,code)=>service(new Request('https://game.example/api/relay',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({player:'a'.repeat(32),action,code,visibility:'listed'})
 }),{deploy:{context:mode,id:'one'}}).then(x=>x.json());
 const created=await run('production','create');
 assert.equal((await run('production','list')).rooms.length,1);
 assert.equal((await run('deploy-preview','list')).rooms.length,0);
 assert.equal((await run('deploy-preview','sync',created.code)).code,'room')
});

test('two game clients can follow an invite, join, start a game and pass a turn',async()=>{
 const html=readFileSync('index.html','utf8');
 const js=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
 const source=js.slice(js.indexOf('const seatKey='),js.indexOf('function relayHome('));
 const {runInNewContext}=await import('node:vm');
 const origin='https://game.example';
 let now=500000,accepted=null,usedURL=null;
 const fn=createRoomHandler(()=>db,()=>now);
 function gameClient(href){
  const {seatKey,relayCall,roomLink,handleInvite}=runInNewContext(source+'\n({seatKey,relayCall,roomLink,handleInvite})',{
   crypto,URL,AbortController,clearTimeout,setTimeout,location:{origin,href},
   relayHome:code=>{accepted=code},
   history:{replaceState:(_state,_title,newUrl)=>{usedURL=newUrl}},
   fetch:(path,options)=>{
    assert.equal(path,config.path);
    return fn(new Request(new URL(path,origin),options),{deploy:{context:'dev',id:'local-client'}});
   }
  });
  const player=seatKey();
  return {roomLink,handleInvite,act:(action,extra={})=>relayCall({action,player,...extra})}
 }
 const host=gameClient(origin+'/');
 const {code}=await host.act('create',{capacity:2,visibility:'private',nickname:'Twilight'});
 const invite=host.roomLink(code);
 assert.equal(invite,origin+'/?room='+code);
 const guest=gameClient(invite);guest.handleInvite();
 assert.equal(accepted,code);assert.equal(usedURL,origin+'/');
 assert.equal((await guest.act('list')).rooms.length,0);
 const lobby=await guest.act('join',{code:accepted,nickname:'Sunrise'});
 assert.deepEqual(lobby.players.map(p=>p.name),['Twilight','Sunrise']);
 const start=await host.act('start',{code});now=start.begins+1;
 const turn=await host.act('sync',{code});
 const answer=prompts.find(p=>p.q===turn.question).sample;
 assert.equal((await host.act('pass',{code,turn:turn.turn,answer})).feedback,'hit');
 const received=await guest.act('sync',{code});
 assert.equal(received.holder,received.me);
 assert.equal(received.players[0].passes,1);
});

