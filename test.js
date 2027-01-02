const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,p),'utf8');
test('High-Low Grid is the only public home experience',()=>{
 const html=read('public/index.html');
 assert.match(html,/highlow\.html/);
 assert.doesNotMatch(html,/poker|blackjack|roulette|casino|wager/i);
});
test('mobile game page contains the full table and responsive layout',()=>{
 const html=read('public/highlow.html');
 for(const id of ['lobby','room','game','opponentTop','opponentLeft','opponentRight','myGrid','drawPile','discardPile','scores','activity'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/@media\(max-width:760px\)/);
 assert.match(html,/drawnWrap/);
 assert.match(html,/100dvh/);
 assert.match(html,/<details class="values">/);
});
test('front end connects to High-Low server and supports live tables and bots',()=>{
 const js=read('public/highlow.js');
 for(const marker of ["'hlList'","'hlCreate'","'hlJoin'","'hlFillBots'","'hlStart'","'hlDraw'","'hlSwap'","'hlDiscard'","'hlZero'","'hlHail'","'hlShift'","'hlNext'"])assert.ok(js.includes(marker),marker);
 assert.match(js,/data-join/);
 assert.match(js,/YOUR TURN · DRAW A CARD/);
 assert.match(js,/drawnWrap/);
 assert.match(js,/CONFIRM ZERO/);
 assert.match(js,/Correct: everyone else gets one final swap/);
 assert.doesNotMatch(js,/window\.confirm/);
 assert.match(js,/FILL WITH BOTS/);
});
test('bottom cards reveal automatically for ten seconds and re-hide',()=>{
 const js=read('public/highlow.js');
 assert.match(js,/revealUntil=Date\.now\(\)\+10000/);
 assert.match(js,/setTimeout\(\(\)=>\{revealUntil=0;revealIndices=\[\];render\(\)\},10050\)/);
});
test('server only registers High-Low Grid events and has no wagering systems',()=>{
 const server=read('server.js');
 assert.match(server,/const highLowRooms = new Map\(\)/);
 assert.match(server,/hlFillBots/);
 assert.match(server,/hlList/);
 assert.match(server,/hlScore/);
 assert.match(server,/correct:false,score/);
 assert.match(server,/correct:true/);
 assert.doesNotMatch(server,/poker|blackjack|roulette|quickGame|wager|tokens|chips/i);
});
test('vacant, inactive, abandoned, and completed tables expire',()=>{
 const server=read('server.js');
 for(const marker of ['60*1000','15*60*1000','2*60*1000','5*60*1000','hlDeleteRoom'])assert.ok(server.includes(marker),marker);
});
test('server exposes a health check and serves the public game files',()=>{
 const server=read('server.js');
 assert.match(server,/app\.get\('\/health'/);
 assert.match(server,/express\.static\(path\.join\(__dirname,'public'\)\)/);
});
