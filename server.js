const http=require('http'),fs=require('fs'),crypto=require('crypto');
const PAGE=fs.readFileSync(__dirname+'/index.html'),ASSO=30,SPEED=+process.env.SPEED||1,rooms={};
const wait=ms=>new Promise(r=>setTimeout(r,ms*SPEED));
const val=(c,hi)=>c===ASSO?(hi?99:-1):c;
const alive=R=>R.P.filter(p=>p.lives>0);
const order=(R,from)=>R.P.map((_,k)=>(from+k)%R.P.length).filter(i=>R.P[i].lives>0);
// ---- bot: conoscono solo ciò che vedrebbe un giocatore al loro posto ----
// nomi dalla scena alternativa italiana
const BOTNAMES=['Post Nebbia','Fight Pausa','Visconti','New Candys','Coca Puma','Laguna Bollente','Gaia Morelli','Vinnie Marakas','Satantango','TA GA DA','Planet Opal','Vanarin','Jesse the Faccio','Gazebo Penguins','Cavalli Mongoli','Umarell','Yuma Birch','Puà'];
// a rotazione: un nome non torna finché non sono usciti tutti gli altri
let botDeck=[];
function botNames(n,me){const out=[];while(out.length<n){if(!botDeck.length)botDeck=shuffle([...BOTNAMES]);const b=botDeck.pop();if(!out.includes(b)&&b.toLowerCase()!==me.toLowerCase())out.push(b)}return out}
const rand=n=>crypto.randomInt(n),pick=a=>a[rand(a.length)];
function shuffle(a){for(let k=a.length-1;k>0;k--){const j=rand(k+1);[a[k],a[j]]=[a[j],a[k]]}return a}
// dichiarazione "a occhio": quante carte della mano sono abbastanza alte
const estimate=(hand,n)=>hand.reduce((s,c)=>s+Math.pow((c===ASSO?39:c)/39,(n-1)*1.3),0);
const nearest=(opts,x)=>opts.reduce((a,b)=>Math.abs(b-x)<Math.abs(a-x)?b:a);
// giocata sensata: need = mi servono ancora prese
function smart(hand,table,need){
  const best=table.length?Math.max(...table.map(t=>t.v)):null;
  const o=hand.map((c,k)=>({k,c,v:val(c,need),hi:need})).sort((a,b)=>a.v-b.v);
  if(best===null)return need?o[o.length-1]:o[0];
  if(need)return o.find(x=>x.v>best)||o[0];
  return o.filter(x=>x.v<best).pop()||o[o.length-1];
}
// difficile: immagina tante distribuzioni delle carte che non vede e gioca la mano fino in fondo
function sample(R,i,queue){
  const known=new Set([...R.P[i].hand,...R.seen]),rest=shuffle([...Array(40).keys()].filter(c=>!known.has(c)));
  return R.P.map((p,j)=>j===i?[...p.hand]:rest.splice(0,p.hand.length));
}
// finisce la mano simulata e restituisce le prese del bot
function playout(R,i,hands,bids,table,queue,mine){
  const got=R.P.map(p=>p.got);table=[...table];queue=[...queue];
  for(;;){
    for(const j of queue){const m=smart(hands[j],table,got[j]<bids[j]);hands[j].splice(m.k,1);table.push({i:j,v:m.v})}
    const w=table.reduce((a,b)=>b.v>a.v?b:a).i;got[w]++;
    if(!hands[i].length)return got[i];
    table=[];queue=order(R,w).filter(j=>hands[j].length);
  }
}
function botBid(R,i,opts){
  const p=R.P[i],n=alive(R).length,nums=opts.map(Number);
  if(R.blind){
    if(R.level==='facile')return pick(opts);
    const others=R.P.filter((q,j)=>j!==i&&q.hand.length),top=Math.max(...others.map(q=>val(q.hand[0],q.bid!==0)));
    if(R.level==='medio')return top<20?'1':'0';
    // difficile: conta le carte non in vista che batterebbero la più alta
    const visible=new Set(others.map(q=>q.hand[0]));let win=0,lose=0;
    for(let c=0;c<40;c++){if(visible.has(c))continue;if(c===ASSO){win++;lose++}else if(c>top)win++;else lose++}
    return win>lose?'1':'0';
  }
  const base=estimate(p.hand,n);
  if(R.level==='facile')return String(nearest(nums,Math.round(base+rand(3)-1)));
  if(R.level==='medio')return String(nearest(nums,Math.round(base)));
  const score=nums.map(()=>0),seats=order(R,R.dealer+1);
  for(let t=0;t<150;t++){
    const hands=sample(R,i),bids=R.P.map((q,j)=>q.bid??Math.round(estimate(hands[j],n)));
    nums.forEach((b,x)=>{const mine=[...bids];mine[i]=b;const g=playout(R,i,hands.map(h=>[...h]),mine,[],seats,null);score[x]-=Math.abs(g-b)});
  }
  return String(nums[score.indexOf(Math.max(...score))]);
}
function botCard(R,i,opts){
  const p=R.P[i],need=p.got<p.bid;
  if(R.level==='facile'&&rand(100)<60)return pick(opts);
  if(R.level!=='difficile'){const m=smart(p.hand,R.table,need);return m.k+':'+(m.c===ASSO&&!m.hi?0:1)}
  const after=R.queue.slice(R.queue.indexOf(i)+1),score=opts.map(()=>0),bids=R.P.map(q=>q.bid||0);
  for(let t=0;t<160;t++){
    const hands=sample(R,i);
    opts.forEach((o,x)=>{
      const [k,h]=o.split(':').map(Number),hs=hands.map(a=>[...a]),c=hs[i].splice(k,1)[0],table=[...R.table,{i,v:val(c,h===1)}];
      let g;
      if(after.length||hs[i].length)g=playout(R,i,hs,bids,table,after,null);
      else g=p.got+(table.reduce((a,b)=>b.v>a.v?b:a).i===i?1:0);
      score[x]-=Math.abs(g-p.bid);
    });
  }
  // a parità, tiene le carte alte se gli servono prese e le scarta se non gli servono
  const tie=o=>val(p.hand[+o.split(':')[0]],o.endsWith('1'))*(need?-.001:.001);
  const total=opts.map((o,x)=>score[x]+tie(o));
  return opts[total.indexOf(Math.max(...total))];
}
// Aspetta la scelta di un giocatore; allo scadere del tempo sceglie la prima
function ask(R,i,kind,opts){return new Promise(res=>{
  const ms=kind==='bid'?30000:20000;
  const done=v=>{clearTimeout(t);R.pend=null;res(v)};
  const bot=R.P[i].bot;
  const t=setTimeout(()=>done(!bot?opts[0]:kind==='bid'?botBid(R,i,opts):botCard(R,i,opts)),(bot?1100:ms)*SPEED);
  R.pend={i,kind,opts,done,id:R.seq=(R.seq||0)+1,end:Date.now()+ms*SPEED,ms};R.turn=i;
})}
async function round(R){
  const d=[...Array(40).keys()];for(let k=39;k;k--){const j=crypto.randomInt(k+1);[d[k],d[j]]=[d[j],d[k]]}
  const size=R.size;R.blind=size===1;R.table=[];
  R.P.forEach(p=>{p.hand=p.lives>0?d.splice(0,size).sort((a,b)=>a-b):[];p.bid=null;p.got=0});
  const seats=order(R,R.dealer+1);let sum=0;R.seen=[];
  for(const [k,i] of seats.entries()){
    const banned=!R.blind&&k===seats.length-1?size-sum:-1;
    R.msg=R.P[i].name+' dichiara';
    const opts=(R.blind?[1,0]:[...Array(size+1).keys()].filter(v=>v!==banned)).map(String);
    const b=+await ask(R,i,'bid',opts);R.P[i].bid=b;sum+=b;
  }
  let lead=seats[0];
  for(let t=0;t<size;t++){
    R.table=[];R.queue=order(R,lead);
    for(const i of R.queue){
      const p=R.P[i];let k=0,hi=!!p.bid;
      if(R.blind){R.turn=i;await wait(800)}
      else{
        R.msg='Gioca '+p.name;
        const opts=p.hand.flatMap((c,n)=>c===ASSO?[n+':1',n+':0']:[n+':1']);
        const [n,h]=(await ask(R,i,'card',opts)).split(':');k=+n;hi=h==='1';
      }
      const c=p.hand.splice(k,1)[0];R.seen.push(c);R.table.push({i,c,v:val(c,hi)});
    }
    const w=R.table.reduce((a,b)=>b.v>a.v?b:a);lead=R.turn=w.i;R.P[w.i].got++;
    R.msg='Presa di '+R.P[w.i].name;await wait(3500);
  }
  const before=alive(R),lost=[];
  before.forEach(p=>{const x=R.blind?+(p.got!==p.bid):Math.abs(p.got-p.bid);p.lives-=x;if(x)lost.push(p.name+' −'+x)});
  R.msg=lost.length?'Vite perse: '+lost.join(', '):'Nessuno perde vite';
  if(!alive(R).length){before.forEach(p=>p.lives=1);R.msg+='. Spareggio con 1 vita'}
  // riepilogo vite: il tavolo si svuota, niente carte dell'ultima presa
  R.summary={id:R.rounds=(R.rounds||0)+1,msg:R.msg,rows:before.map(p=>({i:R.P.indexOf(p),bid:p.bid,got:p.got,lives:Math.max(0,p.lives),
    lost:R.blind?+(p.got!==p.bid):Math.abs(p.got-p.bid)}))};
  R.table=[];R.turn=-1;await wait(7000);R.summary=null;
}
async function game(R){
  R.started=true;R.P.forEach(p=>p.lives=3);R.size=5;R.dealer=crypto.randomInt(R.P.length);
  while(alive(R).length>1){
    await round(R);
    R.size=R.size===1?5:R.size-1;R.dealer=order(R,R.dealer+1)[0];
  }
  R.table=[];R.msg='Ha vinto '+alive(R)[0].name+'!';R.started=false;
}
// Ogni giocatore riceve solo quello che può vedere
function view(R,me){
  return {code:R.code,me,summary:R.summary||null,solo:!!R.solo,chat:R.chat||[],timer:R.pend?{i:R.pend.i,id:R.pend.id,left:R.pend.end-Date.now(),ms:R.pend.ms}:null,msg:R.msg,started:R.started,turn:R.turn,dealer:R.dealer,blind:R.blind,table:R.table,
    pend:R.pend&&R.pend.i===me?{kind:R.pend.kind,opts:R.pend.opts}:null,
    P:R.P.map((p,i)=>({name:p.name,off:!p.bot&&Date.now()-p.seen>8000,lives:p.lives,bid:p.bid,got:p.got,
      hand:R.blind?(i===me?p.hand.map(()=>null):p.hand):(i===me?p.hand:[])}))};
}
function handle(q){
  const name=String(q.name||'').replace(/[<>&"']/g,'').trim().slice(0,12);
  if(q.a==='solo'){
    const n=Math.max(2,Math.min(7,q.bots|0)),level=['facile','medio','difficile'].includes(q.level)?q.level:'medio';
    const code=crypto.randomBytes(3).toString('hex').toUpperCase(),token=crypto.randomUUID(),me=name||'Tu';
    const player=(name,extra)=>({name,seen:Date.now(),lives:3,hand:[],got:0,bid:null,...extra});
    const bots=botNames(n,me);
    const R=rooms[code]={code,solo:true,level,P:[player(me,{token}),...bots.map(b=>player(b,{bot:true}))],table:[],started:false,turn:-1,dealer:-1,msg:''};
    setTimeout(()=>delete rooms[code],6*3600e3).unref();game(R);
    return{code,token};
  }
  if(q.a==='create'||q.a==='join'){
    let R=rooms[String(q.code||'').toUpperCase()];
    if(q.a==='create'){
      const code=crypto.randomBytes(3).toString('hex').toUpperCase();
      R=rooms[code]={code,P:[],table:[],started:false,turn:-1,dealer:-1,msg:'In attesa di giocatori (minimo 3)'};
      setTimeout(()=>delete rooms[code],6*3600e3).unref();
    }
    if(!R||R.solo)return{error:'Stanza non trovata'};
    if(!name)return{error:'Scrivi il tuo nome'};
    // rientro: stesso nome di un giocatore che risulta assente
    const old=R.P.find(p=>p.name.toLowerCase()===name.toLowerCase());
    if(old){
      if(Date.now()-old.seen<8000)return{error:'Nome già in uso in questa stanza'};
      old.seen=Date.now();return{code:R.code,token:old.token};
    }
    if(R.started||R.P.length>=8)return{error:'Partita già iniziata o stanza piena'};
    const token=crypto.randomUUID();R.P.push({name,token,seen:Date.now(),lives:3,hand:[],got:0,bid:null});
    return{code:R.code,token};
  }
  const R=rooms[q.code],me=R?R.P.findIndex(p=>p.token===q.token):-1;
  if(me<0)return{error:'Stanza scaduta',gone:true};
  const text=String(q.v||'').trim().slice(0,120);
  if(q.a==='chat'&&text){R.chat=[...(R.chat||[]),{n:R.P[me].name,t:text,id:R.said=(R.said||0)+1}].slice(-30)}
  R.P[me].seen=Date.now();
  if(q.a==='start'&&me===0&&!R.started&&R.P.length>=3)game(R);
  if(q.a==='play'&&R.pend&&R.pend.i===me&&R.pend.opts.includes(q.v))R.pend.done(q.v);
  return view(R,me);
}
http.createServer((req,res)=>{
  if(req.method!=='POST'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(PAGE)}
  let body='';req.on('data',x=>{body+=x;if(body.length>2000)req.destroy()});
  req.on('end',()=>{let out;try{out=handle(JSON.parse(body))}catch{out={error:'Richiesta non valida'}}
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(out))});
}).listen(process.env.PORT||3000);
