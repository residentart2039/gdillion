// A site-scoped blob per day, with conditional updates to prevent two simultaneous
// submissions overwriting each other. Scoreboard requests never return player keys.
export function blobRepository(store,scope='live'){
 return async (day,player,points)=>{
  const key=scope+'/'+day;
  for(let tries=0;tries<10;tries++){
   const snapshot=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
   const scores=snapshot?snapshot.data:{};
   if(!Object.hasOwn(scores,player)){
    if(points===null)return null;
    scores[player]=points;
    const write=await store.setJSON(key,scores,snapshot?{onlyIfMatch:snapshot.etag}:{onlyIfNew:true});
    if(!write.modified){
     await new Promise(r=>setTimeout(r,Math.random()*Math.min(360,10*2**tries)));
     continue;
    }
   }
   const freq=new Map();
   for(const x of Object.values(scores))freq.set(x,(freq.get(x)||0)+1);
   return {rows:freq,score:scores[player]}
  }
  throw new Error('Busy. Retry with the same player key.')
 }
}
