import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {planGolf} from './golf-ai.mjs';
import {planPool,placeCue} from './pool-ai.mjs';
const BASE=process.argv[2]??'http://localhost:3001';
async function call(path,token,body){const r=await fetch(BASE+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});const d=await r.json();assert.ok(r.ok,`${path}: ${d.error??r.status}`);return d;}
const room=await call('/api/rooms',null,{}), seats=[];
for(let i=0;i<2;i++) seats.push(await call(`/api/rooms/${room.code}/join`,null,{name:`Sports QA ${i+1}`,avatar:'🏌️',color:i?'#ff5fa2':'#3ee0a1'}));
const read=async(i=0)=>(await call(`/api/rooms/${room.code}`,seats[i].token)).view;
const hub=async a=>(await call(`/api/rooms/${room.code}/action`,seats[0].token,a)).view;
const game=async(i,a)=>hubAction(i,{type:'game',action:{...a,phaseId:(await read(i)).game.view.phaseId}});
const hubAction=async(i,a)=>(await call(`/api/rooms/${room.code}/action`,seats[i].token,a)).view;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const heartbeat=setInterval(()=>Promise.all(seats.map((_,i)=>read(i))).catch(()=>{}),4000);
try{
 await hub({type:'selectGame',game:'minigolf'}); await hub({type:'gameSettings',patch:{holes:3,seconds:180,autoNext:false}});await hub({type:'startGame'});
 for(let hole=1;hole<=3;hole++){
  await sleep(5200);
  for(let tries=0;tries<60;tries++){
   let g=(await read()).game.view;
   if(g.phase==='reveal') break;
   assert.equal(g.phase,'play');
   for(let i=0;i<seats.length;i++){
    g=(await read(i)).game.view; if(g.phase!=='play')break;
    if(!g.me.done&&g.me.until<=g.now)await game(i,{type:'shoot',stroke:g.me.strokes,...planGolf(g.me.ball,g.course,g.now+350-g.courseEpoch)});
   }
   await sleep(1000);
  }
  const g=(await read()).game.view;assert.equal(g.phase,'reveal');
  for(const p of Object.values(g.players)){assert.equal(p.holed,true);assert.ok(p.history.at(-1)<12);}
  assert.equal(g.meta.scoreUnit,'strokes'); await game(0,{type:'advance'});
 }
 const golf=(await read()).game.view;assert.equal(golf.phase,'recap');assert.ok(golf.winners.length);
 console.log('✓ Mini Golf: two real HTTP players, three completed holes, stroke scoring, winners and recap');
 await hub({type:'backToLobby'});await hub({type:'selectGame',game:'pool'});await hub({type:'startGame'});await sleep(5200);
 let shots=0, placements=0;
 while(shots<Number(process.env.POOL_SHOTS??8)){
  const g=(await read()).game.view;if(g.phase==='recap')break;
  if(g.phase==='rolling'){await sleep(700);continue;}
  assert.equal(g.phase,'turn');const i=seats.findIndex(s=>s.playerId===g.shooter);assert.ok(i>=0);
  if(g.ballInHand){await game(i,{type:'place',...placeCue(g.balls)});placements++;continue;}
  const next=await game(i,{type:'shoot',...(shots===1?{angle:Math.PI,power:1}:planPool(g))});assert.equal(next.game.view.phase,'rolling');shots++;
 }
 while((await read()).game.view.phase==='rolling') await sleep(700);
 const result=(await read()).game.view;
 if(result.phase==='recap') {
  assert.ok(result.winner===0||result.winner===1);
  assert.deepEqual(result.winners,result.teams[result.winner]);
  assert.equal(result.wins[result.winner],1);
  console.log('✓ Pool: complete rack, winning team and recap');
 }
 assert.ok(shots>1); assert.ok(placements>0); console.log(`✓ Pool: ${shots} physics shots, ${placements} cue placements, shooter changes and server animation completion`);
 if(process.env.QA_FIXTURE)writeFileSync(process.env.QA_FIXTURE,JSON.stringify({room,seats}),{mode:0o600});
 if(!process.env.QA_KEEP){await hub({type:'endGame'});assert.equal((await read()).game.finished,true);await hub({type:'backToLobby'});}
}finally{clearInterval(heartbeat);}
