import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {runInNewContext} from 'node:vm';
import {dailyFor} from '../shared/schedule.mjs';
const html=readFileSync('index.html','utf8');
const bankStart=html.indexOf('{',html.indexOf('id="bank"'));
const CATS=JSON.parse(html.slice(bankStart,html.indexOf('</script>',bankStart))).cats;
const code=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
function chunk(from,to){
 const a=code.indexOf(from),b=code.indexOf(to,a);assert(a>=0&&b>a,from);
 return code.slice(a,b)
}
function session(){
 const items=new Map();
 const localStorage={getItem:key=>items.get(key)??null,setItem:(key,value)=>items.set(key,value)};
 let day='2026-12-15';
 class Clock extends Date {constructor(...args){super(...(args.length?args:[day+'T12:00:00']))}}
 return runInNewContext([
   chunk('const ZONES=','let ledges='),
   chunk('let focusTopic=','let TIME='),
   chunk('const PER=7','// Only Daily Runs'),
   chunk('const runsTodayKey=','const glyph='),
   chunk('function startUnlimited','function calendarView'),
   "let mode='game',started=0,locked=0;function start(){started++} function enterU(){locked++}",
   "({againText,zoneAt,remaining,allowance,dayKey,getDaily,getStreak,captureDay,markDay,keep,saveDaily:score=>keep('gddaily',{day:dayKey(),score}),",
   "startUnlimited,calendar,counts:()=>[started,locked],",
   "picks:(k,d)=>{kind=k;runDay=d;return chooseRun().map(x=>x.id)},changeDay})"
 ].join('\n'),{localStorage,Date:Clock,CATS,changeDay:(next)=>{day=next}})
}
test('every score still maps to the original milestone',()=>{
 const {zoneAt}=session();
 for(let n=0;n<=700;n++)assert.equal(zoneAt(n),[60,140,230,340].filter(d=>d<=n).length)
});
test('past days replay exactly the same seven prompts in the original order',()=>{
 const s=session();
 for(let n=0;n<32;n++){
   const d=new Date(Date.UTC(2026,11,12+n)).toISOString().slice(0,10);
   const expected=dailyFor(d).map(q=>q.id);
   assert.equal(expected.length,7);
   for(const kind of ['daily','past'])assert.deepEqual(Array.from(s.picks(kind,d)),expected)
 }
});
test('missed day repairs the streak without replacing today or crediting older replays',()=>{
 const s=session();
 s.keep('gdstreak',{n:1,last:'2026-12-13'});s.captureDay();
 s.saveDaily(310);s.markDay(s.dayKey(),310,true);assert.equal(s.getStreak(),1);
 assert.equal(s.markDay('2026-12-14',0,false),true);assert.equal(s.getStreak(),3);
 s.markDay('2026-12-14',700,false);s.markDay('2026-12-12',500,false);
 assert.equal(s.getStreak(),3);assert.equal(s.getDaily().score,310);assert.equal(s.calendar()['2026-12-14'].score,0);
 assert.equal(s.remaining(),2);
});
test('finish today first, spend exactly two starts, then roll over',()=>{
 const s=session();s.markDay('2026-12-14',115,false);assert.equal(s.remaining(),0);
 s.startUnlimited();assert.deepEqual([...s.counts()],[0,1]);
 s.saveDaily(0);assert.equal(s.remaining(),2);s.startUnlimited();assert.equal(s.remaining(),1);
 s.startUnlimited();s.startUnlimited();assert.deepEqual([...s.counts()],[2,2]);assert.equal(s.allowance(),'Tomorrow');
 s.changeDay('2026-12-16');assert.equal(s.allowance(),'After daily');
 assert.equal(s.remaining(),0);s.saveDaily(600);assert.equal(s.remaining(),2)
});
test('the result button says Continue run while a free play remains',()=>{
 const s=session();s.saveDaily(120);assert.equal(s.againText(),'Continue run');
 s.startUnlimited();assert.equal(s.againText(),'Continue run');
 s.startUnlimited();assert.equal(s.againText(),'Past runs');
 s.picks('past','2026-12-14');assert.equal(s.againText(),'Past runs')
});

test('bonus menu offers Daily, a topic choice or two non-ranked modes at the limit',()=>{
 const s=session(),buttons={};
 let selected='';
 const run=runInNewContext([
   chunk('function headLine','function startUnlimited'),
   'enterU'
 ].join('\n'),{
   getDaily:s.getDaily,remaining:s.remaining,dayNum:()=>4,
   topicSheet:()=>{selected='topics'}, sheet:html=>{selected=html},
   ico:()=>'', $:key=>(buttons[key]??={}),
   calendarView:()=>{selected='archive'},relayHome:()=>{selected='rooms'}
 });
 run();assert.match(selected,/Finish today’s Daily Run/);
 assert.equal(typeof buttons.playDay.onclick,'function');
 s.saveDaily(150);run();assert.equal(selected,'topics');
 s.startUnlimited();run();assert.equal(selected,'topics');
 s.startUnlimited();run();assert.match(selected,/Both extra runs used/);
 buttons.moreDays.onclick();assert.equal(selected,'archive');
 buttons.moreRooms.onclick();assert.equal(selected,'rooms')
});
test('the game bundle includes only daily and multiplayer server calls',()=>{
 assert.deepEqual([...code.matchAll(/fetch\('([^']+)'/g)].map(m=>m[1]),['/api/daily','/api/relay']);
 assert.doesNotMatch(code,/previewKey|checkoutDemo|showPaidPreview|passOffer|playtest|testPay|accessOpen/);
 assert.equal(CATS.length,603);
 assert.equal(new Set(CATS.map(c=>c.id)).size,603);
 assert.ok(CATS.every(c=>c.n>0&&c.q));
});

