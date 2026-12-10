/* ---------- Stockfish dans le navigateur ---------- */
// Chargé à la première utilisation seulement. Stockfish 17.1 « lite » en WebAssembly monothread (7 Mo, pas besoin de
// SharedArrayBuffer, que GitHub Pages ne permet pas) ; s'il ne démarre pas (navigateur ancien, CDN injoignable), repli
// sur Stockfish 10 en asm.js (1,5 Mo, nettement plus faible). Un Worker doit venir de la même origine que la page :
// le script est donc téléchargé puis lancé depuis un Blob ; Stockfish 17 lit l'adresse de son .wasm dans le fragment.
const Engine=(()=>{
 const SF17='https://unpkg.com/stockfish@17.1.0/src/stockfish-17.1-lite-single-03e3232',
  SOURCES=[{v:17,js:SF17+'.js',wasm:SF17+'.wasm',wait:45000},{v:10,js:'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js',wait:20000}];
 let worker=null,ready=null,busy=Promise.resolve(),version=null,multi=1;
 function launch(s){
  if(s.wasm&&typeof WebAssembly!=='object')return Promise.reject(new Error(tx('WebAssembly absent')));
  return fetch(s.js).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.text()}).then(src=>new Promise((resolve,reject)=>{
   const w=new Worker(URL.createObjectURL(new Blob([src],{type:'text/javascript'}))+(s.wasm?'#'+encodeURIComponent(s.wasm):''));
   const fail=err=>{clearTimeout(timer);try{w.terminate()}catch(e){}reject(err)},timer=setTimeout(()=>fail(new Error(tx('délai dépassé'))),s.wait);
   w.onerror=e=>{e.preventDefault?.();fail(new Error(e.message||tx('erreur du moteur')))};
   w.onmessage=e=>{if(String(e.data).startsWith('uciok')){clearTimeout(timer);w.onerror=null;resolve(w)}};
   w.postMessage('uci')}));
 }
 function start(){
  if(!ready)ready=SOURCES.reduce((p,s)=>p.catch(()=>launch(s).then(w=>{worker=w;version=s.v;multi=1})),Promise.reject())
   .catch(err=>{ready=null;throw err});
  return ready}
 // Toujours à pleine force : la force limitée de Stockfish (UCI_Elo, Skill Level) tire son coup au hasard après une recherche
 // peu profonde et laisse passer de vraies gaffes, même à haut niveau. La force limitée est faite par pickMove() (jeu.js).
 function setMulti(n){if(n===multi)return;multi=n;worker.postMessage('setoption name MultiPV value '+n)}
 // Meilleur coup, évaluation (en centipions, du point de vue du camp au trait) et variante principale (coups UCI),
 // une recherche à la fois. opts.multipv : lines = les meilleurs coups [{u, score}] de la dernière profondeur complète,
 // du meilleur au moins bon (une seule ligne sinon).
 function move(fen,ms,opts={}){
  const job=busy.then(start).then(()=>new Promise(resolve=>{let score=0,mate=null,pv=[];const byD={};setMulti(opts.multipv||1);
   worker.onmessage=e=>{const line=String(e.data),m=line.match(/score (cp|mate) (-?\d+)/),p=line.match(/ pv (.+)$/);
    if(m&&!/(lower|upper)bound/.test(line)){   // une borne n'est qu'une recherche partielle
     const s=m[1]==='cp'?+m[2]:(+m[2]>0?1000:-1000),k=+(line.match(/ multipv (\d+)/)||[0,1])[1],d=+(line.match(/ depth (\d+)/)||[0,0])[1];
     if(k===1){score=s;mate=m[1]==='mate'?+m[2]:null;if(p)pv=p[1].trim().split(/\s+/)}
     if(p)(byD[d]??={})[k]={u:p[1].trim().split(/\s+/)[0],score:s}}
    if(line.startsWith('bestmove')){const u=line.split(' ')[1],n=Math.max(0,...Object.values(byD).map(o=>Object.keys(o).length));
     const d=Object.keys(byD).map(Number).filter(x=>Object.keys(byD[x]).length===n).sort((a,b)=>b-a)[0];
     const lines=d==null?[]:Object.keys(byD[d]).map(Number).sort((a,b)=>a-b).map(k=>byD[d][k]);
     resolve({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4],score,mate,pv:pv[0]===u?pv:[u],lines})}};
   worker.postMessage('position fen '+fen);worker.postMessage('go movetime '+ms)}));
  busy=job.catch(()=>{});return job}
 return {start,move,get version(){return version}}})();

/* Indice : le meilleur coup de Stockfish sur une position, en clair. Promesse de {from, to, san, text} (null si aucun coup) */
function engineHint(fen,ms=1500){
 return Engine.move(fen,ms).then(r=>{const G=new Chess(fen),white=G.turn()==='w',mv=G.move({from:r.from,to:r.to,promotion:r.promotion||'q'});
  if(!mv)return null;
  const n=r.mate!=null&&Math.abs(r.mate),p=Math.round(winPct(r.score))+PC;
  const ev=r.mate!=null?(r.mate>0?(white?tx('mat en {n} pour les Blancs',{n}):tx('mat en {n} pour les Noirs',{n}))
    :(white?tx('les Blancs se font mater en {n}',{n}):tx('les Noirs se font mater en {n}',{n})))
   :white?tx('{p} de chances de gain pour les Blancs',{p}):tx('{p} de chances de gain pour les Noirs',{p});
  return {from:mv.from,to:mv.to,san:mv.san,text:tx('Stockfish joue {m} (flèche) · {ev}.',{m:`<b>${esc(mv.san)}</b>`,ev})}})}
