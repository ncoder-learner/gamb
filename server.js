const express=require('express');
const http=require('http');
const crypto=require('crypto');
const path=require('path');
const {Server}=require('socket.io');
const app=express();
const server=http.createServer(app);
const PORT=process.env.PORT||3000;
const CLIENT_ORIGIN=[...new Set([...(process.env.CLIENT_ORIGIN||'').split(','),'https://gamb-mu.vercel.app','https://gamehunk-mu.vercel.app'].map(x=>x.trim()).filter(Boolean))];
const isVercelPreview=origin=>/^https:\/\/gamb-git-[a-z0-9-]+-neal-singhal-s-projects\.vercel\.app$/i.test(String(origin||''))||/^https:\/\/gamehunk-[a-z0-9-]+-neal-singhal-s-projects\.vercel\.app$/i.test(String(origin||''));
app.use((req,res,next)=>{const origin=req.headers.origin;if(origin&&(CLIENT_ORIGIN.includes(origin)||isVercelPreview(origin))){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS')}if(req.method==='OPTIONS')return res.sendStatus(204);next()});
app.use(express.static(path.join(__dirname,'public')));
app.get('/health',(_,res)=>res.json({ok:true,service:'highlow-grid'}));
const io=new Server(server,{cors:{origin:(origin,cb)=>cb(null,!origin||CLIENT_ORIGIN.includes(origin)||isVercelPreview(origin)),methods:['GET','POST']}});
function uid(prefix='id'){return prefix+'_'+crypto.randomBytes(8).toString('hex')}
// High-Low Grid: four-player realtime card game with automatic bot opponents.
const highLowRooms = new Map();
const HL_SUITS = ['♠','♥','♦','♣'];
const HL_RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
function hlShuffle(a){for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
function hlDeck(){return hlShuffle(HL_SUITS.flatMap(s=>HL_RANKS.map(r=>({rank:r,suit:s}))))}
function hlValue(c){return c.rank==='K'?0:c.rank==='A'?1:['J','Q'].includes(c.rank)?10:Number(c.rank)}
function hlScore(grid){const counts={};for(const c of grid)counts[c.rank]=(counts[c.rank]||0)+1;let score=0;for(const [rank,n] of Object.entries(counts))if(n%2)score+=hlValue({rank});return score}
function hlPublic(room,viewer){return {code:room.code,status:room.status,phase:room.phase,round:room.round,turnId:room.turnId,hostId:room.hostId,kings:room.kings,discardTop:room.discard.at(-1)||null,roundScores:room.roundScores,totalScores:room.totalScores,log:room.log,players:room.players.map(p=>({id:p.id,name:p.name,connected:p.bot||p.connected,bot:!!p.bot,grid:p.id===viewer?p.grid:p.grid.map(()=>null),totalScore:p.totalScore}))}}
function hlSend(room){room.lastActivity=Date.now();for(const p of room.players){const s=p.socketId&&io.sockets.sockets.get(p.socketId);if(s)s.emit('hlState',{room:hlPublic(room,p.id),me:{id:p.id,name:p.name}})}for(const s of io.sockets.sockets.values())s.emit('hlRooms',{})}
function hlLog(room,msg){room.log.push(msg);room.log=room.log.slice(-30)}
function hlCurrent(room,socket){return room?.players.find(p=>p.socketId===socket.id)}
function hlAdvance(room){const i=room.players.findIndex(p=>p.id===room.turnId);room.turnId=room.players[(i+1)%room.players.length].id;room.phase='turn';room.drawn=null;hlSend(room);hlRunBots(room)}
function hlEndRound(room,bonus={}){if(room.phase==='roundEnd'||room.phase==='gameEnd')return;room.phase='roundEnd';room.roundScores={};for(const p of room.players){const score=bonus[p.id]??hlScore(p.grid);room.roundScores[p.id]=score;p.totalScore+=score}hlLog(room,'Round '+room.round+' scored.');hlSend(room)}
function hlShift(room){if(!room.players.every(p=>p.shiftPick))return;const outgoing=room.players.map(p=>[p.grid[p.shiftPick.top],p.grid[p.shiftPick.bottom]]);room.players.forEach((p,i)=>{const prev=(i-1+room.players.length)%room.players.length;p.grid[p.shiftPick.top]=outgoing[prev][0];p.grid[p.shiftPick.bottom]=outgoing[prev][1];p.shiftPick=null});hlLog(room,'A King triggered a clockwise shift.');room.phase='turn';room.turnId=room.shiftResume;hlSend(room);hlRunBots(room)}
function hlKing(room,card){if(card?.rank!=='K')return false;room.kings++;hlLog(room,'A King was discarded. Shift triggered ('+room.kings+'/4).');if(room.kings>=4){hlEndRound(room);return true}room.phase='shift';room.shiftResume=room.players[(room.players.findIndex(p=>p.id===room.turnId)+1)%room.players.length].id;room.players.forEach(p=>p.shiftPick=null);hlSend(room);hlRunBots(room);return true}
function hlDeal(room){const d=hlDeck();room.draw=d;room.discard=[];room.players.forEach(p=>{p.grid=d.splice(0,4);p.peeked=false;p.drawn=null;p.shiftPick=null});room.discard.push(d.pop());room.kings=0;room.roundScores={};room.phase='turn';room.turnId=room.players[0].id;room.status='PLAYING';room.log=[];hlLog(room,'Round '+room.round+' begins.');hlSend(room);hlRunBots(room)}
function hlBotStep(room){if(room.status!=='PLAYING')return;if(room.phase==='shift'){const p=room.players.find(x=>x.bot&&!x.shiftPick);if(!p)return; p.shiftPick={top:crypto.randomInt(0,2),bottom:crypto.randomInt(2,4)};hlLog(room,p.name+' chose cards for the King shift.');hlSend(room);if(room.players.every(x=>x.shiftPick))hlShift(room);else hlRunBots(room);return}
 if(room.phase==='hail'){const p=room.players.find(x=>x.id===room.turnId);if(!p?.bot)return;const c=room.draw.pop();if(!c){hlEndRound(room,room.hailBonus);return}let best=0,bestScore=Infinity;for(let i=0;i<4;i++){const g=p.grid.slice();g[i]=c;const score=hlScore(g);if(score<bestScore){bestScore=score;best=i}}room.discard.push(p.grid[best]);p.grid[best]=c;room.hailBonus[p.id]=hlScore(p.grid)===0?-1:hlScore(p.grid);room.hailIndex++;if(room.hailIndex>=room.hailPlayers.length){hlEndRound(room,room.hailBonus);return}room.turnId=room.hailPlayers[room.hailIndex];hlSend(room);hlRunBots(room);return}
 if(room.phase==='turn'){const p=room.players.find(x=>x.id===room.turnId);if(!p?.bot)return;const c=room.draw.pop();if(!c){hlEndRound(room);return}const before=hlScore(p.grid);let best=-1,bestScore=before;for(let i=0;i<4;i++){const g=p.grid.slice();g[i]=c;const score=hlScore(g);if(score<bestScore){bestScore=score;best=i}}if(best>=0){const old=p.grid[best];p.grid[best]=c;room.discard.push(old);hlLog(room,p.name+' swapped a card.');if(hlKing(room,old))return}else{room.discard.push(c);hlLog(room,p.name+' discarded a draw.')}hlAdvance(room)}
}
function hlRunBots(room){if(room.botTimer)clearTimeout(room.botTimer);room.botTimer=setTimeout(()=>hlBotStep(room),650)}
io.on('connection',socket=>{
 socket.on('hlList',(_,ack)=>{const tables=[...highLowRooms.values()].filter(r=>r.status==='LOBBY'&&r.players.length<4&&r.players.some(p=>!p.bot&&p.connected&&p.socketId&&io.sockets.sockets.has(p.socketId))).map(r=>({code:r.code,host:r.players.find(p=>p.id===r.hostId)?.name||'Host',players:r.players.length,bots:r.players.some(p=>p.bot)})).sort((a,b)=>b.players-a.players);ack?.({ok:true,tables})});
 socket.on('hlCreate',({name}={},ack)=>{const clean=String(name||'').trim().slice(0,18);if(!clean)return ack?.({ok:false,error:'Enter a name.'});let code;do{code=crypto.randomBytes(3).toString('hex').toUpperCase()}while(highLowRooms.has(code));const p={id:uid('hlp'),name:clean,socketId:socket.id,connected:true,bot:false,grid:[],peeked:false,totalScore:0,shiftPick:null,drawn:null};const room={code,hostId:p.id,players:[p],status:'LOBBY',phase:'lobby',round:1,kings:0,draw:[],discard:[],turnId:null,roundScores:{},log:[],shiftResume:null,botTimer:null,createdAt:Date.now(),lastActivity:Date.now()};highLowRooms.set(code,room);socket.join('hl:'+code);socket.data.hlRoom=code;socket.data.hlPlayer=p.id;hlSend(room);ack?.({ok:true,room:hlPublic(room,p.id),me:{id:p.id,name:p.name}})});
 socket.on('hlJoin',({name,code}={},ack)=>{const room=highLowRooms.get(String(code||'').toUpperCase()),clean=String(name||'').trim().slice(0,18);if(!room||room.status!=='LOBBY')return ack?.({ok:false,error:'Table not found or already started.'});if(room.players.length>=4)return ack?.({ok:false,error:'This table is full.'});if(!clean)return ack?.({ok:false,error:'Enter a name.'});const p={id:uid('hlp'),name:clean,socketId:socket.id,connected:true,bot:false,grid:[],peeked:false,totalScore:0,shiftPick:null,drawn:null};room.players.push(p);socket.join('hl:'+room.code);socket.data.hlRoom=room.code;socket.data.hlPlayer=p.id;hlSend(room);ack?.({ok:true,room:hlPublic(room,p.id),me:{id:p.id,name:p.name}})});
 socket.on('hlFillBots',({room:code}={},ack)=>{const room=highLowRooms.get(code),p=hlCurrent(room,socket);if(!room||!p||p.id!==room.hostId||room.status!=='LOBBY')return ack?.({ok:false,error:'Only the host can fill an open lobby.'});const added=4-room.players.length;for(let i=0;i<added;i++){const n=room.players.filter(x=>x.bot).length+1;room.players.push({id:uid('hlbot'),name:'Grid Bot '+n,bot:true,connected:true,socketId:null,grid:[],peeked:false,totalScore:0,shiftPick:null,drawn:null})}hlSend(room);ack?.({ok:true,added})});
 socket.on('hlStart',({room:code}={},ack)=>{const room=highLowRooms.get(code),p=hlCurrent(room,socket);if(!room||!p||room.hostId!==p.id)return ack?.({ok:false,error:'Only the host can start.'});if(room.players.length!==4)return ack?.({ok:false,error:'Fill all four seats before starting.'});room.round=1;room.players.forEach(p=>p.totalScore=0);hlDeal(room);ack?.({ok:true})});
 socket.on('hlPeek',(_,ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.status!=='PLAYING')return ack?.({ok:false,error:'Peeking is unavailable right now.'});p.peeked=true;ack?.({ok:true,cards:p.grid.slice(2,4)});hlSend(room)});
 socket.on('hlDraw',({source}={},ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.phase!=='turn'||room.turnId!==p.id||p.drawn)return ack?.({ok:false,error:'Wait for your turn.'});let c;if(source==='discard')c=room.discard.pop();else c=room.draw.pop();if(!c)return ack?.({ok:false,error:'The draw pile is empty.'});p.drawn=c;ack?.({ok:true,card:c})});
 socket.on('hlSwap',({index}={},ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.phase!=='turn'||room.turnId!==p.id||!p.drawn||!Number.isInteger(index)||index<0||index>3)return ack?.({ok:false,error:'Select one of your four cards.'});const old=p.grid[index];p.grid[index]=p.drawn;p.drawn=null;room.discard.push(old);hlLog(room,p.name+' swapped a card.');if(hlKing(room,old))return ack?.({ok:true});hlAdvance(room);ack?.({ok:true})});
 socket.on('hlDiscard',(_,ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.phase!=='turn'||room.turnId!==p.id||!p.drawn)return ack?.({ok:false,error:'Draw a card first.'});const c=p.drawn;p.drawn=null;room.discard.push(c);hlLog(room,p.name+' discarded a card.');if(hlKing(room,c))return ack?.({ok:true});hlAdvance(room);ack?.({ok:true})});
 socket.on('hlZero',(_,ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.phase!=='turn'||room.turnId!==p.id||p.drawn)return ack?.({ok:false,error:'Declare Zero at the start of your turn.'});if(hlScore(p.grid)!==0){hlLog(room,p.name+' called Zero incorrectly.');hlAdvance(room);return ack?.({ok:true})}room.phase='hail';room.zeroCaller=p.id;room.hailPlayers=room.players.filter(x=>x.id!==p.id).map(x=>x.id);room.hailIndex=0;room.hailBonus={[p.id]:-2};room.turnId=room.hailPlayers[0];hlLog(room,p.name+' declared Zero. Hail Mary draws begin.');hlSend(room);hlRunBots(room);ack?.({ok:true})});
 socket.on('hlHail',({index}={},ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.phase!=='hail'||room.turnId!==p.id||!Number.isInteger(index)||index<0||index>3)return ack?.({ok:false,error:'Not your Hail Mary turn.'});const c=room.draw.pop();if(!c){hlEndRound(room,room.hailBonus);return ack?.({ok:false,error:'Draw pile empty.'})}room.discard.push(p.grid[index]);p.grid[index]=c;room.hailBonus[p.id]=hlScore(p.grid)===0?-1:hlScore(p.grid);room.hailIndex++;if(room.hailIndex>=room.hailPlayers.length){hlEndRound(room,room.hailBonus);ack?.({ok:true});return}room.turnId=room.hailPlayers[room.hailIndex];hlSend(room);hlRunBots(room);ack?.({ok:true})});
 socket.on('hlShift',({top,bottom}={},ack)=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(!room||!p||room.phase!=='shift'||p.shiftPick||!Number.isInteger(top)||top<0||top>1||!Number.isInteger(bottom)||bottom<2||bottom>3)return ack?.({ok:false,error:'Choose one top and one bottom card.'});p.shiftPick={top,bottom};hlShift(room);hlSend(room);hlRunBots(room);ack?.({ok:true})});
 socket.on('hlNext',({room:code}={},ack)=>{const room=highLowRooms.get(code),p=hlCurrent(room,socket);if(!room||!p||!['roundEnd','gameEnd'].includes(room.phase))return ack?.({ok:false,error:'Round is not complete.'});if(p.id!==room.hostId)return ack?.({ok:false,error:'Only the host can continue.'});if(room.round>=3){room.phase='gameEnd';room.status='DONE';hlSend(room);ack?.({ok:true});return}room.round++;hlDeal(room);ack?.({ok:true})});
 socket.on('hlLeave',({room:code}={},ack)=>{const room=highLowRooms.get(code),p=hlCurrent(room,socket);if(room&&p){room.players=room.players.filter(x=>x.id!==p.id);socket.leave('hl:'+code);if(!room.players.length){clearTimeout(room.botTimer);highLowRooms.delete(room.code)}else{if(room.hostId===p.id)room.hostId=room.players.find(x=>!x.bot)?.id||room.players[0].id;hlSend(room)}}socket.data.hlRoom=null;socket.data.hlPlayer=null;ack?.({ok:true})});
 socket.on('disconnect',()=>{const room=highLowRooms.get(socket.data.hlRoom),p=hlCurrent(room,socket);if(room&&p){p.connected=false;if(room.status==='LOBBY'&&room.hostId===p.id){room.players=room.players.filter(x=>x.id!==p.id);if(!room.players.length)highLowRooms.delete(room.code);else room.hostId=room.players.find(x=>!x.bot)?.id||room.players[0].id}hlSend(room)}});
});

// Expire High-Low Grid tables: empty lobbies, idle tables, and completed games are removed automatically.
function hlDeleteRoom(room,reason='Table expired.'){
  if(!room||!highLowRooms.has(room.code))return;
  if(room.botTimer)clearTimeout(room.botTimer);
  for(const p of room.players){
    const s=p.socketId&&io.sockets.sockets.get(p.socketId);
    if(s){s.leave('hl:'+room.code);if(s.data.hlRoom===room.code){s.data.hlRoom=null;s.data.hlPlayer=null;}s.emit('hlRoomClosed',{code:room.code,reason});}
  }
  highLowRooms.delete(room.code);
}
setInterval(()=>{
  const now=Date.now();
  for(const room of [...highLowRooms.values()]){
    const connectedHumans=room.players.filter(p=>!p.bot&&p.connected&&p.socketId&&io.sockets.sockets.has(p.socketId));
    const idleFor=now-(room.lastActivity||room.createdAt||now);
    if(room.phase==='gameEnd'||room.status==='DONE'){
      if(idleFor>=5*60*1000)hlDeleteRoom(room,'This completed table was cleared.');
      continue;
    }
    if(room.status==='LOBBY'){
      if(!connectedHumans.length&&idleFor>=60*1000)hlDeleteRoom(room,'This empty table expired.');
      else if(idleFor>=15*60*1000)hlDeleteRoom(room,'This inactive table expired.');
      continue;
    }
    if(room.status==='PLAYING'&&!connectedHumans.length&&idleFor>=2*60*1000){
      hlDeleteRoom(room,'This abandoned game was cleared.');
    }
  }
},15000).unref?.();

// Expire stale invitations and destroy abandoned rooms after a short reconnect grace period.
setInterval(()=>{const now=Date.now();for(const room of [...rooms.values()]){room.joinRequests=(room.joinRequests||[]).filter(r=>now-r.at<90000&&io.sockets.sockets.has(r.socketId));const hasHuman=room.players.some(p=>!p.bot&&p.connected&&p.socketId&&io.sockets.sockets.has(p.socketId));if(hasHuman){room.abandonedAt=null;continue}const grace=room.status==='LOBBY'?60000:120000;if(!room.abandonedAt){const times=room.players.filter(p=>!p.bot&&Number.isFinite(p.disconnectedAt)).map(p=>p.disconnectedAt);room.abandonedAt=times.length?Math.max(...times):now-grace}if(now-room.abandonedAt>=grace){for(const p of [...room.players])removePlayer(room,p);rooms.delete(room.code)}}},15000).unref?.();

server.listen(PORT,'0.0.0.0',()=>console.log(`High-Low Grid server listening on ${PORT}`));
