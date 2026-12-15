// Local game preview using temporary standings and an in-memory room database.
import {createServer} from 'node:http';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {BlobsServer} from '@netlify/blobs/server';
import {setEnvironmentContext} from '@netlify/blobs';
import daily from '../netlify/functions/daily/index.mjs';
import {createRoomHandler} from '../shared/room-handler.mjs';

const game=readFileSync('index.html');
const pg=new PGlite();
await pg.exec(readFileSync('netlify/database/migrations/20261214000001_gdillion_rooms.sql','utf8'));
const directory=mkdtempSync(join(tmpdir(),'gdillion-demo-'));
const blobs=new BlobsServer({directory,token:'local',logger:()=>{}});
const {port}=await blobs.start();
const addr='http://127.0.0.1:'+port;
setEnvironmentContext({siteID:'gdillion-preview',token:'local',edgeURL:addr,uncachedEdgeURL:addr});
const relay=createRoomHandler(()=>pg);
const base='http://127.0.0.1:4184';
const server=createServer(async(req,res)=>{
 try{
  if (req.headers.host!=='127.0.0.1:4184'||(req.headers.origin&&req.headers.origin!==base))return res.writeHead(403).end();
  const url=new URL(req.url,base);
  if(url.pathname==='/'&&req.method==='GET'){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   return res.end(game);
  }
  const handler=url.pathname==='/api/daily'?daily:url.pathname==='/api/relay'?relay:null;
  if(!handler)return res.writeHead(404).end();
  if(!['GET','POST'].includes(req.method))return res.writeHead(405).end();
  let size=0;
  const chunks=[];
  for await(const buf of req){
   if((size+=buf.length)>8192)return res.writeHead(413).end();
   chunks.push(buf);
  }
  const request=new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?Buffer.concat(chunks):undefined});
  const response=await handler(request,{deploy:{id:'local-qa',context:'dev'}});
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
 }catch{
  res.writeHead(500).end('Local game test failed.');
 }
});
server.listen(4184,'127.0.0.1',()=>console.log('GDillion local preview at '+base));
async function cleanup(){
 server.close();
 await blobs.stop();
 await pg.close();
 rmSync(directory,{recursive:true,force:true});
}
process.once('SIGINT',cleanup);
process.once('SIGTERM',cleanup);
