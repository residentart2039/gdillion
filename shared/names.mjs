// Compare folded text without modifying the name displayed to other players.
const lookalikes={а:'a',ɑ:'a',α:'a',в:'b',β:'b',с:'c',ϲ:'c',ԁ:'d',е:'e',ε:'e',ғ:'f',ɡ:'g',һ:'h',н:'h',і:'i',ı:'i',ι:'i',ј:'j',κ:'k',к:'k',ӏ:'l',м:'m',ո:'n',п:'n',о:'o',ο:'o',ø:'o',р:'p',ρ:'p',ԛ:'q',г:'r',ѕ:'s',т:'t',τ:'t',υ:'u',ս:'u',ν:'v',ѡ:'w',х:'x',χ:'x',у:'y',ү:'y',ß:'ss',æ:'ae',ł:'l',ð:'d'};
const leet={'0':'o','1':'i','2':'z','3':'e','4':'a','5':'s','6':'g','7':'t','8':'b','9':'g'};
const compact=s=>s.replace(/(.)\1+/gu,'$1');
const offensive=[
 'fuck','fuk','fck','fucq','fuq','phuck','fuxk','shit','shyt','sh1t','shthead','bullshit','bitch','biatch','b1tch','bytch','bichass','asshole','arsehole','dumbass','jackass','asshat','asswipe','badass','fatass','bigass','bastard','douchebag','dipshit','piss','cunt','pussy','dickhead','dicksuck','dickwad','cockhead','cocksuck','blowjob','handjob','ballsack','motherf','porn','penis','vagina','dildo','hentai','nsfw','wanker','slut','whore','hoeass','cumshot','jizz','boobs','titties','analplug','buttplug','horny','sexy','sexgod','rapist','molest','pedophile','killyourself','kysnow','nigger','nigga','niger','nigah','niggar','niggr','negger','nibba','nygga','faggot','fagot','faggy','retard','tranny','chink','spichead','kike','hitler','nazi','heilhitler','puta','mierda','pendejo','chingada','cabron','joder','putain','merde'
].map(compact);
// Short fragments are checked separately to avoid matching class, assist,
// grass, Scunthorpe-like names with separators, game titles and ordinary names.
const short=/^(?:x+)?(?:as{2,}|ars[e]+|cum|sex|dick|cock|fag|twat|tits|anal|kys|hoe|nig|wtf|stfu|rape|damn|crap|prick|suck|jerkoff|bich|sht|fk|fu)(?:x+)?$/;
function folded(name){
 return name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/./gu,c=>lookalikes[c]||c)
}
export const nameKey=name=>folded(name).replace(/[\s_-]/gu,'');
function offensiveName(name){
 const raw=folded(name);
 const tokens=[raw.replace(/[\s_-]/g,''),...raw.split(/[\s_-]+/)];
 for(const t of tokens){
  if(!t)continue;
  const word=t.replace(/[0-9]/g,c=>leet[c]);
  for(const v of [word,word.replaceAll('i','l'),t.replace(/[0-9]/g,''),t.replace(/^\d+|\d+$/g,'').replace(/[0-9]/g,c=>leet[c])]){
   const key=compact(v);
   if(offensive.some(w=>key.includes(w))||short.test(v)||short.test(key))return true;
   if(/^(?:x+)?(?:dick|cock|c[uo]m|sex|fag|kys|rape|ass)(?:x+|lord|god|boy|man|girl|king|master|face|head|hole|lover|sucker|guy|dash|demon|gd|pro|player|kid|69|420|lol|you|me|dog|cat)$/.test(v))return true;
   if(/(?:^|gd|the|big|little|demon|suckmy|eatmy|my|your|ilove|im|pro|ur)(?:dick|cock|cum|sex|fag|rape|ass)(?:s|x+)?$/.test(v))return true
  }
 }
 return false
}
export function validateNickname(value){
 if(value==null||value==='')return {name:''};
 if(typeof value!=='string'||value.length>60||/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u.test(value))return {error:'nickname'};
 const name=value.normalize('NFKC').trim().replace(/\s+/g,' ');
 if(!name)return {name:''};
 if(!/^[\p{L}\p{N}_ -]{1,14}$/u.test(name)||!/[\p{L}\p{N}]/u.test(name))return {error:'nickname'};
 if(offensiveName(name))return {error:'language'};
 return {name}
}
