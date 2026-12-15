import {readFileSync, mkdirSync, copyFileSync, existsSync} from 'node:fs';
import {Script} from 'node:vm';
import {dailyFor} from './shared/schedule.mjs';

const html=readFileSync('index.html','utf8');
const start=html.indexOf('{',html.indexOf('id="bank"'));
const {cats}=JSON.parse(html.slice(start,html.indexOf('</script>',start)));
if(!Array.isArray(cats)||cats.length<7)throw new Error('Game question bank incomplete');
const code=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
if(!code.includes("fetch('/api/daily'")||!code.includes("fetch('/api/relay'"))throw new Error('Missing game API');
new Script(code,{filename:'gdillion.js'});
if(dailyFor('2026-12-14').length!==7)throw new Error('Invalid schedule');
mkdirSync('public',{recursive:true});
copyFileSync('index.html','public/index.html');
copyFileSync('privacy.html','public/privacy.html');
if(existsSync('ads.txt'))copyFileSync('ads.txt','public/ads.txt');
console.log('Built GDillion with '+cats.length+' categories.');
