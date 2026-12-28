import { mkdir, cp, writeFile, readFile } from 'node:fs/promises';
import { build } from 'esbuild';
let config={};try{config=JSON.parse(await readFile('config.json','utf8'))}catch(e){if(e.code!=='ENOENT')throw e;}
const url=process.env.SUPABASE_URL||config.url||'',key=process.env.SUPABASE_PUBLISHABLE_KEY||config.publishableKey||'';
if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url)) throw Error('Stel SUPABASE_URL in als https://<project-ref>.supabase.co');
if(!key.startsWith('sb_publishable_') && !/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) throw Error('Stel SUPABASE_PUBLISHABLE_KEY in (publishable of legacy anon).');
if(key.startsWith('eyJ')){const payload=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString());if(payload.role!=='anon')throw Error('Alleen een anon key mag in de frontend.');}
await mkdir('public',{recursive:true});
for(const f of ['index.html','style.css','app.js','cloud.js','model.js'])await cp('src/'+f,'public/'+f);
await build({entryPoints:['src/sdk.js'],bundle:true,format:'iife',outfile:'public/sdk.js',minify:true});
await writeFile('public/config.js','window.EETWIJS_CONFIG='+JSON.stringify({url:url.replace(/\/$/,''),key})+';\n');
console.log('GitHub Pages-build gereed.');
