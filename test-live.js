const WebSocket=require('ws');const URL='wss://who-drew-that.onrender.com';
const N=5,cl=[];let code=null,log=[];
function mk(i){return new Promise(res=>{const ws=new WebSocket(URL);const c={ws,i,id:null,st:null,tok:null,chat:0,strokes:0};
 ws.on('open',()=>{ws.send(JSON.stringify({t:'signup',user:'tp'+i+Date.now()%100000,pass:'secret12'}))});
 ws.on('message',d=>{const m=JSON.parse(d);if(m.t==='authok')ws.send(JSON.stringify(i===0?{t:'create'}:{t:'join',code}));if(m.t==='autherr')log.push('AUTHERR '+m.m);if(m.t==='joined'){c.id=m.id;c.tok=m.token;if(i===0)code=m.code;res(c)}if(m.t==='state'){c.st=m;react(c)}if(m.t==='s0')c.strokes++;if(m.t==='chat')c.chat++;if(m.t==='err')log.push('ERR '+m.m)});cl.push(c)})}
const done={};function react(c){const s=c.st,ph=s.phase,k=ph+(s.turn?s.turn.i:'')+c.i;if(done[k])return;
 if(ph==='draw'&&s.turn.drawer===c.id){done[k]=1;c.ws.send(JSON.stringify({t:'s0',c:1,s:5,x:100,y:100}));c.ws.send(JSON.stringify({t:'s1',pts:[[200,200],[300,300]]}))}
 if(ph==='discuss'){done[k]=1;c.ws.send(JSON.stringify({t:'chat',text:'hello'}));c.ws.send(JSON.stringify({t:'ready'}))}
 if(ph==='vote'||ph==='runoff'){done[k]=1;const imp=cl.find(x=>x.st&&x.st.you.role==='imposter');const tgt=(ph==='runoff'?s.tied:s.players.map(p=>p.id)).filter(id=>id!==c.id);const pickid=tgt.includes(imp.id)&&imp.id!==c.id?imp.id:tgt[0];c.ws.send(JSON.stringify({t:'vote',target:pickid}))}
 if(ph==='defense'&&s.accused===c.id){done[k]=1;c.ws.send(JSON.stringify({t:'defense',text:'trust me'}));setTimeout(()=>c.ws.send(JSON.stringify({t:'defdone'})),200)}
 if(ph==='guess'&&s.you.role==='imposter'){done[k]=1;c.ws.send(JSON.stringify({t:'guess',text:'wrong'}))}
 if(ph==='result'){done[k]=1;log.push('RESULT '+JSON.stringify(s.result).slice(0,200));
   // leak check
   const imp=cl.find(x=>x.st.you.role==='imposter');}}
(async()=>{for(let i=0;i<N;i++)await mk(i);
 // leak check during reveal
 cl[0].ws.send(JSON.stringify({t:'settings',s:{drawSecs:10,discSecs:30,rounds:1,hint:true,cat:'all'}}));
 cl[0].ws.send(JSON.stringify({t:'start'}));
 await new Promise(r=>setTimeout(r,800));
 const imp=cl.find(x=>x.st.you.role==='imposter');const raw=JSON.stringify(imp.st);
 const insd=cl.find(x=>x.st.you.role==='insider');const subj=insd.st.you.subject.en;
 log.push('imposter count '+cl.filter(x=>x.st.you.role==='imposter').length+' ; subject leaked to imposter: '+raw.includes(subj));
 // reconnect test: drop P3 and rejoin
 const p=cl[3];p.ws.close();await new Promise(r=>setTimeout(r,300));
 const w2=new WebSocket(URL);w2.on('open',()=>w2.send(JSON.stringify({t:'rejoin',token:p.tok})));w2.on('message',d=>{const m=JSON.parse(d);if(m.t==='state'){p.st=m;p.ws=w2;react(p)}if(m.t==='s0')p.strokes++;});
 // in the discuss phase, auto-ready from all; wait for result
 const t0=Date.now();while(!log.some(l=>l.startsWith('RESULT'))&&Date.now()-t0<110000)await new Promise(r=>setTimeout(r,500));
 log.push('strokes seen by P0: '+cl[0].strokes+', chats '+cl[0].chat+', elapsed '+Math.round((Date.now()-t0)/1000)+'s');
 console.log(log.join('\n'));process.exit(0)})();
