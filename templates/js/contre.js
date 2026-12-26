/* ---------- t'entraîner contre les ouvertures de l'adversaire (onglet Adversaire) ---------- */
// Tu joues depuis le début ; il répond comme dans ses parties, au hasard selon la fréquence de ses coups. Quand la position
// n'est plus dans ses parties, Stockfish continue à peu près à son niveau. Chacun de tes coups est jugé (jeu.js).
const CT_PAUSE=350;   // ms avant qu'il joue un coup de ses parties (il n'y a rien à calculer)
let ct=null,ctGames=[],ctRows=[],ctBook=null;   // ctBook : promesse du livre de ses coups
const ctKey=G=>G.fen().split(' ').slice(0,3).join(' ');   // position, trait et roques : les interversions se rejoignent
// Ses coups par position où c'est à lui : {position: {coup: [ses parties]}}. Préparé par petits morceaux, sans figer la page
// (1 à 2 s de calcul pour 150 parties, davantage sur un téléphone).
async function opponentBook(list){const book={};let t0=performance.now();
 for(const g of list){if(performance.now()-t0>25){await new Promise(r=>setTimeout(r));t0=performance.now()}
  const G=new Chess();for(const s of g.moves){const his=(G.turn()==='w')===g.white,k=his?ctKey(G):null,mv=G.move(s,{sloppy:true});
  if(!mv)break;if(his){const o=book[k]??={};(o[mv.san]??=[]).push(g)}}}
 return book}
// Ses coups dans une position : {coup: nombre de parties}, dans l'ouverture choisie d'abord, sinon dans toutes ses parties
function bookAt(book,k,only){const all=Object.entries(book[k]||{}),count=f=>Object.fromEntries(all.map(([s,l])=>[s,l.filter(f).length]).filter(x=>x[1]));
 const o=only?count(g=>only.has(g)):{};return Object.keys(o).length?o:all.length?count(()=>true):null}
// Coup tiré au hasard selon sa fréquence ; un coup déjà rencontré dans cette séance sort moins souvent, pour voir ses autres choix
function bookMove(moves,seen,k,rnd=Math.random){const L=Object.entries(moves).map(([san,n])=>({san,n,w:n/(1+(seen[k+san]||0))}));
 let r=rnd()*L.reduce((t,x)=>t+x.w,0),i=0;while(i<L.length-1&&(r-=L[i].w)>=0)i++;
 seen[k+L[i].san]=(seen[k+L[i].san]||0)+1;
 return {san:L[i].san,n:L[i].n,total:L.reduce((t,x)=>t+x.n,0)}}

function contreHTML(games,rows){ct=null;ctGames=games;ctRows=rows;ctBook=opponentBook(games);
 const n=col=>games.filter(g=>g.white===(col==='Noirs')).length,btn=(col,label)=>`<button data-ct="${col}"${n(col)?'':' disabled'}>${label}</button>`;
 return `<section class="panel" id="ctPanel"><h2>${tx('T\'entraîner contre ses ouvertures')}</h2><p class="sub">${tx('Joue ton répertoire depuis le premier coup : il répond comme dans ses parties, puis Stockfish continue à peu près à son niveau. Chacun de tes coups est jugé.')}</p>
  <div class="filters">${btn('Blancs',tx('Jouer avec les Blancs'))}${btn('Noirs',tx('Jouer avec les Noirs'))}</div>
  <div class="rep" id="ctGame" hidden><div><div class="board mini playing" id="ctBoard"></div>
   <div class="evalbar" id="ctEval" hidden title="${tx('Tes chances de gain selon Stockfish')}"><div></div><span></span></div>
   <div class="boardnav"><button id="ctBack" aria-label="${tx('Coup précédent')}" title="${tx('Coup précédent')}">◀</button></div><div class="feedback" id="ctFb"></div></div>
  <div class="tpanel"><h3 id="ctTitle"></h3><p id="ctPath" class="reppath"></p>
   <div class="filters"><button id="ctHint">${tx('Indice')}</button><button id="ctAgain">${tx('Recommencer')}</button><button id="ctStop">${tx('Arrêter et voir le bilan')}</button></div></div></div></section>`}

// col : ta couleur ; row : ligne du tableau des ouvertures (ses parties dans cette ouverture passent d'abord), ou null
function ctStart(col,row,seen={}){const rating=ctGames[0].rating,own=LEVELS.find(l=>l[0]==='moi');
 ct={G:new Chess(),col,row,me:col==='Noirs'?'b':'w',only:row&&new Set(row.games),elo:rating||own?.[1]||null,
  seen,pre:{},log:{},judge:null,win:null,busy:false,over:false,gen:0,sel:null,eh:null,info:'',msg:'',ko:false};
 $('ctGame').hidden=false;$('ctTitle').textContent=row?row.name:tx('Toutes ses ouvertures');ctNext()}
function ctNext(){const c=ct;if(!c.G.game_over()&&c.G.turn()!==c.me)return ctReply();ctEval();ctDraw()}
function ctEval(){const c=ct,G=c.G,fen=G.fen();
 if(G.game_over()){c.over=true;c.win=G.in_checkmate()?(G.turn()===c.me?0:100):50;return}
 preEval(c.pre,fen).then(p=>{if(!p||ct!==c||G.fen()!==fen)return;c.win=winPct(p.score);ctDraw()})}
// Le jugement peut arriver après sa réponse : gardé si ton coup est encore dans la partie, affiché si c'est ton dernier
function ctJudge(c,x,after){return Promise.all([x.pre,after]).then(([p,a])=>{const h=c.G.history();if(!p||a==null||ct!==c||h[x.n-1]!==x.mv.san)return;
 c.log[x.n]=judgeMove(p,x.fen,x.mv,a);if(h.length<=x.n+1)c.judge=c.log[x.n];ctDraw()})}
async function ctReply(x){const c=ct,G=c.G,gen=c.gen,fen=G.fen(),k=ctKey(G);c.judge=null;c.msg='';
 if(G.game_over()){ctEval();ctDraw();return x&&ctJudge(c,x,terminalScore(G))}
 c.busy=true;ctDraw();
 const moves=bookAt(await ctBook,k,c.only);if(ct!==c||c.gen!==gen)return;
 if(moves){const m=bookMove(moves,c.seen,k);if(x)ctJudge(c,x,preEval(c.pre,fen).then(p=>p&&p.score));
  return setTimeout(()=>{if(ct!==c||c.gen!==gen)return;G.move(m.san);c.busy=false;
   c.info=m.total===1?tx('Il a joué {m} dans sa seule partie passée par cette position.',{m:`<b>${esc(m.san)}</b>`}):tx('Il joue {m} dans {n} de ses {t} parties passées par cette position.',{m:`<b>${esc(m.san)}</b>`,n:m.n,t:m.total});ctNext()},CT_PAUSE)}
 c.info=c.elo?tx('Position absente de ses parties : Stockfish continue au niveau ≈ {e} Elo.',{e:c.elo}):tx('Position absente de ses parties : Stockfish continue à pleine force.');ctDraw();
 engineReply(fen,c.elo).then(async r=>{if(ct!==c||c.gen!==gen)return;if(x)await ctJudge(c,x,r.after);if(ct!==c||c.gen!==gen)return;
  G.move({from:r.from,to:r.to,promotion:r.promotion||'q'});c.busy=false;ctNext()})
 .catch(()=>{if(ct===c&&c.gen===gen)ctFail()})}
function ctFail(){const c=ct;c.busy=false;c.eh=null;c.ko=true;c.msg=tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).');ctDraw()}
function ctDraw(){const c=ct,G=c.G,h=G.history({verbose:true}),l=h[h.length-1],fen=G.fen(),mine=!c.over&&!c.busy&&G.turn()===c.me;
 $('ctBoard').innerHTML=boardHTML(G,c.me==='b',{last:l?[l.from,l.to]:[],sel:c.sel,arrow:c.eh?.to&&c.eh.fen===fen?[c.eh.from,c.eh.to]:null,targets:mine&&c.sel?G.moves({square:c.sel,verbose:true}):[]});
 $('ctEval').hidden=c.win==null;if(c.win!=null)evalBar($('ctEval'),c.win,c.me);
 $('ctPath').textContent=h.map((m,i)=>moveLabel(i,m.san)).join(' ');
 $('ctBack').disabled=!h.some(m=>m.color===c.me);$('ctHint').disabled=!mine||c.eh?.fen===fen;$('ctStop').disabled=c.over;
 const end=G.in_checkmate()?(G.turn()===c.me?tx('Échec et mat : tu as perdu.'):`<b>${tx('Échec et mat, tu as gagné !')}</b>`):G.game_over()?tx('Partie nulle.'):c.over?tx('Partie arrêtée.'):'';
 const state=end||(c.ko?'':c.busy?tx('Il réfléchit…'):tx('À toi de jouer.'));
 $('ctFb').className='feedback'+(c.ko||c.judge?.bad?' ko':'');
 $('ctFb').innerHTML=[c.judge&&judgeHTML(c.judge),!c.over&&c.info&&`<span id="ctInfo">${c.info}</span>`,c.msg,state].filter(Boolean).join(' ')+(c.over?judgeRecap(c.log,G.history()):'')}
function ctBack(){const c=ct,G=c.G;c.gen++;Object.assign(c,{busy:false,over:false,ko:false,sel:null,eh:null,judge:null,msg:'',info:''});
 let m;do m=G.undo();while(m&&m.color!==c.me);ctNext()}
function ctClick(sq){const c=ct,G=c.G;if(c.over||c.busy||G.turn()!==c.me)return;
 if(c.sel&&G.moves({square:c.sel,verbose:true}).some(m=>m.to===sq)){const fen=G.fen(),pre=preEval(c.pre,fen),mv=G.move({from:c.sel,to:sq,promotion:'q'});
  c.sel=c.eh=null;c.info='';return ctReply({pre,fen,mv,n:G.history().length})}
 const p=G.get(sq);c.sel=p&&p.color===c.me&&c.sel!==sq?sq:null;ctDraw()}
function ctHint(){const c=ct,fen=c.G.fen();c.eh={fen};c.msg=tx('Stockfish cherche le meilleur coup…');ctDraw();
 engineHint(fen).then(h=>{if(ct!==c||c.G.fen()!==fen)return;c.eh=h&&{fen,...h};c.msg=h?tx('Indice : {h}',{h:h.text}):tx('Aucun coup possible.');ctDraw()})
 .catch(()=>{if(ct===c&&c.G.fen()===fen)ctFail()})}
$('oppOut').addEventListener('click',e=>{const go=e.target.closest('[data-ct]'),sq=e.target.closest('#ctBoard .sq'),id=e.target.closest('button')?.id;
 if(go){const row=ctRows[go.dataset.ct];ctStart(row?row.col:go.dataset.ct,row||null);return $('ctGame').scrollIntoView({block:'center'})}
 if(!ct)return;
 if(sq)ctClick(sq.dataset.sq);else if(id==='ctBack')ctBack();else if(id==='ctHint')ctHint();else if(id==='ctAgain')ctStart(ct.col,ct.row,ct.seen);
 else if(id==='ctStop'){ct.gen++;ct.busy=false;ct.over=true;ct.sel=null;ct.msg='';ctDraw()}});
