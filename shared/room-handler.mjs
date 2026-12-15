import {relay} from './relay.mjs';

// The deployment branch and the production game never share a lobby directory.
export function createRoomHandler(getPool, clock=Date.now){
 return async function rooms(request,context={}){
  const deploy=context.deploy||{}, mode=deploy.context||process.env.CONTEXT||'local';
  const scope=mode==='production'?'live':'sandbox-'+(deploy.id||mode);
  try{
   const pool=getPool();
   if(request.method==='GET'&&new URL(request.url).searchParams.get('health')==='1'){
    await pool.query('SELECT 1 FROM gdillion_rooms WHERE scope=$1 LIMIT 1',[scope]);
    return Response.json({rooms:'ready'},{headers:{'Cache-Control':'no-store'}});
   }
   return await relay(request,pool,clock,scope)
  }catch{
   return Response.json({code:'unavailable',error:'Rooms are temporarily unavailable. Try again shortly.'},
    {status:503,headers:{'Cache-Control':'no-store'}})
  }
 }
}
