import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer as createNetServer} from 'node:net';
import {fileURLToPath} from 'node:url';
const serverPath=fileURLToPath(new URL('../server.mjs',import.meta.url));
let child,baseUrl;
async function freePort(){
  const server=createNetServer();
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const {port}=server.address();
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}
before(async()=>{
  const port=await freePort();baseUrl='http://127.0.0.1:'+port;
  child=spawn(process.execPath,[serverPath],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{...process.env,PORT:String(port),HOST:'127.0.0.1',NODE_ENV:'test',SUPABASE_URL:'',SUPABASE_ANON_KEY:'',VEXUSN_SESSION_SECRET:'',OPENAI_API_KEY:'',VEXUSN_AI_ENABLED:'false',PESAPAL_CONSUMER_KEY:'',PESAPAL_CONSUMER_SECRET:'',PESAPAL_IPN_ID:''},stdio:'ignore'});
  let ready=false;
  for(let i=0;i<60;i++){
    if(child.exitCode!==null)throw new Error('VEXUSN server exited before startup.');
    try{const r=await fetch(baseUrl+'/api/health',{signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  if(!ready)throw new Error('VEXUSN server did not become ready.');
});
after(async()=>{if(child&&!child.killed){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}});
test('public AI workspace page and assets are served without requiring an account',async()=>{
  const page=await fetch(baseUrl+'/studio');assert.equal(page.status,200);assert.equal((page.headers.get('content-type')||'').startsWith('text/html'),true);
  const html=await page.text();assert.match(html,/Turn ideas into/);assert.match(html,/AI Workspace/);
  const js=await fetch(baseUrl+'/studio.js');assert.equal(js.status,200);assert.match(await js.text(),/localDraft/);
  const css=await fetch(baseUrl+'/studio.css');assert.equal(css.status,200);assert.match(await css.text(),/vx-studio-grid/);
});
test('no-cost mode reports AI unavailable and rejects billable chat requests',async()=>{
  const health=await fetch(baseUrl+'/api/health').then(r=>r.json());assert.equal(health.aiAvailable,false);
  const response=await fetch(baseUrl+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'test'}]})});
  assert.equal(response.status,503);
});

test('Studio cloud draft API rejects unsigned reads, writes and deletes',async()=>{
  const list=await fetch(baseUrl+'/api/studio/projects');
  assert.equal(list.status,401);
  const save=await fetch(baseUrl+'/api/studio/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'00000000-0000-4000-8000-000000000001',title:'Unauthorised draft',mode:'builder',prompt:'test',output:'test'})});
  assert.equal(save.status,401);
  const remove=await fetch(baseUrl+'/api/studio/projects/00000000-0000-4000-8000-000000000001',{method:'DELETE'});
  assert.equal(remove.status,401);
});

test('assistant conversation API rejects unsigned reads, writes and deletes',async()=>{
  const list=await fetch(baseUrl+'/api/assistant/conversation');
  assert.equal(list.status,401);
  const save=await fetch(baseUrl+'/api/assistant/conversation',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'user',content:'private note'}]})});
  assert.equal(save.status,401);
  const remove=await fetch(baseUrl+'/api/assistant/conversation',{method:'DELETE'});
  assert.equal(remove.status,401);
});
