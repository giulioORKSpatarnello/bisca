const http=require('http'),fs=require('fs'),crypto=require('crypto');
const PAGE=fs.readFileSync(__dirname+'/index.html'),ASSO=30,SPEED=+process.env.SPEED||1,rooms={};
const wait=ms=>new Promise(r=>setTimeout(r,ms*SPEED));
const val=(c,hi)=>c===ASSO?(hi?99:-1):c;
const alive=R=>R.P.filter(p=>p.lives>0);
const order=(R,from)=>R.P.map((_,k)=>(from+k)%R.P.length).filter(i=>R.P[i].lives>0);
// Aspetta la scelta di un giocatore; allo scadere del tempo sceglie la prima
function ask(R,i,kind,opts){return new Promise(res=>{
  const ms=kind==='bid'?20000:30000;
  const done=v=>{clearTimeout(t);R.pend=null;res(v)};
  const t=setTimeout(()=>done(opts[0]),ms*SPEED);
  R.pend={i,kind,opts,done,id:R.seq=(R.seq||0)+1,end:Date.now()+ms*SPEED,ms};R.turn=i;
})}
async function round(R){
  const d=[...Array(40).keys()];for(let k=39;k;k--){const j=crypto.randomInt(k+1);[d[k],d[j]]=[d[j],d[k]]}
  const size=R.size;R.blind=size===1;R.table=[];
  R.P.forEach(p=>{p.hand=p.lives>0?d.splice(0,size).sort((a,b)=>a-b):[];p.bid=null;p.got=0});
  const seats=order(R,R.dealer+1);let sum=0;
  for(const [k,i] of seats.entries()){
    const banned=!R.blind&&k===seats.length-1?size-sum:-1;
    R.msg=R.P[i].name+' dichiara';
    const opts=(R.blind?[1,0]:[...Array(size+1).keys()].filter(v=>v!==banned)).map(String);
    const b=+await ask(R,i,'bid',opts);R.P[i].bid=b;sum+=b;
  }
  let lead=seats[0];
  for(let t=0;t<size;t++){
    R.table=[];
    for(const i of order(R,lead)){
      const p=R.P[i];let k=0,hi=!!p.bid;
      if(R.blind){R.turn=i;await wait(800)}
      else{
        R.msg='Gioca '+p.name;
        const opts=p.hand.flatMap((c,n)=>c===ASSO?[n+':1',n+':0']:[n+':1']);
        const [n,h]=(await ask(R,i,'card',opts)).split(':');k=+n;hi=h==='1';
      }
      const c=p.hand.splice(k,1)[0];R.table.push({i,c,v:val(c,hi)});
    }
    const w=R.table.reduce((a,b)=>b.v>a.v?b:a);lead=R.turn=w.i;R.P[w.i].got++;
    R.msg='Presa di '+R.P[w.i].name;await wait(3500);
  }
  const before=alive(R),lost=[];
  before.forEach(p=>{const x=R.blind?+(p.got!==p.bid):Math.abs(p.got-p.bid);p.lives-=x;if(x)lost.push(p.name+' −'+x)});
  R.msg=lost.length?'Vite perse: '+lost.join(', '):'Nessuno perde vite';
  if(!alive(R).length){before.forEach(p=>p.lives=1);R.msg+='. Spareggio con 1 vita'}
  R.turn=-1;await wait(7000);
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
  return {code:R.code,me,chat:R.chat||[],timer:R.pend?{i:R.pend.i,id:R.pend.id,left:R.pend.end-Date.now(),ms:R.pend.ms}:null,msg:R.msg,started:R.started,turn:R.turn,dealer:R.dealer,blind:R.blind,table:R.table,
    pend:R.pend&&R.pend.i===me?{kind:R.pend.kind,opts:R.pend.opts}:null,
    P:R.P.map((p,i)=>({name:p.name,off:Date.now()-p.seen>8000,lives:p.lives,bid:p.bid,got:p.got,
      hand:R.blind?(i===me?p.hand.map(()=>null):p.hand):(i===me?p.hand:[])}))};
}
function handle(q){
  const name=String(q.name||'').replace(/[<>&"']/g,'').trim().slice(0,12);
  if(q.a==='create'||q.a==='join'){
    let R=rooms[String(q.code||'').toUpperCase()];
    if(q.a==='create'){
      const code=crypto.randomBytes(3).toString('hex').toUpperCase();
      R=rooms[code]={code,P:[],table:[],started:false,turn:-1,dealer:-1,msg:'In attesa di giocatori (minimo 4)'};
      setTimeout(()=>delete rooms[code],6*3600e3).unref();
    }
    if(!R)return{error:'Stanza non trovata'};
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
  if(q.a==='start'&&me===0&&!R.started&&R.P.length>=4)game(R);
  if(q.a==='play'&&R.pend&&R.pend.i===me&&R.pend.opts.includes(q.v))R.pend.done(q.v);
  return view(R,me);
}
http.createServer((req,res)=>{
  if(req.method!=='POST'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(PAGE)}
  let body='';req.on('data',x=>{body+=x;if(body.length>2000)req.destroy()});
  req.on('end',()=>{let out;try{out=handle(JSON.parse(body))}catch{out={error:'Richiesta non valida'}}
    res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(out))});
}).listen(process.env.PORT||3000);
