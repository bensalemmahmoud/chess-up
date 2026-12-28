/* ---------- juger la position : exercices courts, choisis d'après les causes d'erreur de « Écris ta variante » ---------- */
// forces : trouver tous les échecs et toutes les prises (les tiens ou ceux de l'adversaire) ; calme : faut-il calculer ici ?
// echange : faut-il échanger ? finale : est-elle gagnée ? compare : laquelle de deux positions est la meilleure ?
// Les réponses viennent des évaluations déjà dans le rapport (erreurs du joueur, positions calmes, parties de joueurs forts) :
// pas de moteur, sauf pour « Pourquoi ? ». srs.juger = {t, ex, h:[[date, exercice, réussi]…]}.
const JG_HISTORY=400,JG_RECENT=30,JG_LOSS=5,JG_WON=300,JG_EVEN=40,JG_STABLE=6,JG_TRIES=25;
const JG_EX={
 forces:[tx('Échecs et prises'),tx('Clique sur chaque échec et chaque prise possible (la pièce, puis sa case d\'arrivée), même les plus absurdes. C\'est la liste à parcourir avant tout calcul.')],
 calme:[tx('Calme ou à calculer ?'),tx('Savoir quand s\'arrêter pour calculer : dans certaines positions un plan suffit, dans d\'autres un seul coup est bon.')],
 echange:[tx('Faut-il échanger ?'),tx('Un échange change la position pour de bon : compare ce que chaque camp perd, pas seulement la valeur des pièces.')],
 finale:[tx('Cette finale est-elle gagnée ?'),tx('Le jugement à avoir avant de simplifier : regarde les pions passés, les rois et l\'activité des pièces.')],
 compare:[tx('Laquelle est la meilleure ?'),tx('Deux positions issues du même point de départ : c\'est la comparaison à faire au bout de chaque calcul.')]};
// Cause d'erreur dans « Écris ta variante » → l'exercice qui la travaille
const VA_TRAIN={candidat:'forces',defense:'forces',suite:'forces',choix:'compare',vision:'visu',arret:'calme',eval:'compare'};
function vaTopCause(min=3){const by={};vaHist().slice(-VA_RECENT).forEach(([,k])=>{if(k!=='ok')by[k]=(by[k]||0)+1});
 const [k,n]=Object.entries(by).sort((a,b)=>b[1]-a[1])[0]||[];return n>=min?k:null}
let jgCur=null;
const jgRec=()=>srs.juger||(srs.juger={t:0,h:[]});
const jgMain=()=>VA_TRAIN[vaTopCause()];   // exercice conseillé (« visu » : l'autre mode)
const jgExo=()=>jgRec().ex in JG_EX?jgRec().ex:jgMain() in JG_EX?jgMain():'forces';
function trainCause(k){const e=VA_TRAIN[k];if(e==='visu')return setMode('visu');setMode('juger');jgRec().ex=e;jgRec().t=Date.now();saveSrs();jgNext()}

const jgAny=a=>a[Math.floor(Math.random()*a.length)],jgSide=fen=>fen.split(' ')[1];
const jgMine=()=>D.moments.filter(m=>m.best);
const jgMove=(fen,m)=>new Chess(fen).move(m,{sloppy:true}),jgUci=u=>({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]||'q'});
// Échange : prise d'une pièce de même valeur (pas un pion), que l'adversaire peut reprendre
function jgTrade(fen,m){const G=new Chess(fen),mv=G.move(m,{sloppy:true});
 return mv&&mv.captured&&mv.captured!=='p'&&VAL[mv.captured]===VAL[mv.piece]&&G.moves({verbose:true}).some(x=>x.to===mv.to)?mv:null}
// Une position d'une partie de joueur fort : test(k, G, coups) rend une question ou null ; parties et coups pris au hasard
function jgScan(test){for(let t=0;t<JG_TRIES&&PARTIES.length;t++){const p=jgAny(PARTIES),moves=p.m.split(' '),G=new Chess(),found=[];
  for(let k=0;k<moves.length;k++){if(k>=DV_START&&p.e[k]!=null){const q=test(p,k,G,moves);if(q)found.push(q)}if(!dvUci(G,moves[k]))break}
  if(found.length)return jgAny(found)}
 return null}
const jgLoss=(p,k,c)=>{const s=c==='w'?1:-1;return p.e[k+1]==null?0:winPct(s*p.e[k])-winPct(s*p.e[k+1])};

// Échanges dans les erreurs du joueur : [joués à tort, manqués], calculés une fois
let jgOwn=null;
function jgOwnTrades(){if(jgOwn)return jgOwn;jgOwn=[[],[]];
 for(const m of jgMine()){if(!/x/.test(m.best+m.san))continue;const b=jgTrade(m.fen,m.best),s=jgTrade(m.fen,m.san);
  if(b?!s:s&&!(m.alts||[]).includes(m.san))jgOwn[b?1:0].push({fen:m.fen,src:m,mv:b||s,best:m.best,other:m.san})}
 return jgOwn}
const JG_MAKE={
 forces(){for(let t=0;t<JG_TRIES;t++){const m=jgAny([...jgMine(),...D.etudes||[]]);if(!m)return null;
   if(new Chess(m.fen).in_check())continue;const adv=Math.random()<.5,fen=adv?flipFen(m.fen):m.fen;if(!fen)continue;const G=new Chess(fen);if(G.in_check())continue;
   const L={};G.moves({verbose:true}).filter(x=>x.captured||/[+#]/.test(x.san)).forEach(x=>L[x.from+x.to]??=x.san.replace(/=[QRBN]/,''));
   if(Object.keys(L).length<2||Object.keys(L).length>9)continue;
   return {fen,flip:jgSide(m.fen)==='b',list:L,got:{},best:adv?null:m.best,src:m,
    q:adv?tx('Que peut forcer l\'adversaire ? Trouve ses échecs et ses prises, comme si c\'était à lui de jouer.'):tx('Trouve tous tes échecs et toutes tes prises.')}}
  return null},
 calme(){const T=jgMine().filter(m=>m.wb-m.wa>=T_GAP&&!(m.alts||[]).length&&(/[x+#]/.test(m.best)||(m.mot||[]).length)),C=D.etudes||[];
  if(!T.length&&!C.length)return null;const hot=T.length&&(!C.length||Math.random()<.5),m=jgAny(hot?T:C);
  return {fen:m.fen,flip:jgSide(m.fen)==='b',src:m,best:m.best,other:hot?m.san:null,v:hot?'1':'0',opts:[['0',tx('Calme : un plan suffit')],['1',tx('Il faut calculer')]],
   q:tx('C\'est à toi de jouer. Cette position est-elle calme ?'),
   why:hot?tx('Un seul bon coup ici : {b}. En partie, {m} a coûté {n} points de chances de gain.',{b:vaB(m.best),m:vaB(m.san),n:Math.round(m.wb-m.wa)})
    :tx('Position calme : l\'évaluation ne bouge pas dans les coups qui suivent. Améliore ta pièce la moins active ; Stockfish joue {b}.',{b:vaB(m.best)})}},
 echange(){const yes=Math.random()<.5,own=jgOwnTrades()[yes?1:0];
  const master=()=>jgScan((p,k,G,moves)=>{const u=p.b[k];if(!u)return null;
   if(yes){if(!G.get(u.slice(2,4)))return null;const mv=jgTrade(G.fen(),jgUci(u));return mv&&{fen:G.fen(),mv,best:mv.san}}
   if(!G.get(moves[k].slice(2,4))||u===moves[k]||jgLoss(p,k,G.turn())<JG_LOSS)return null;
   const f=G.fen(),mv=jgTrade(f,jgUci(moves[k]));return mv&&!jgTrade(f,jgUci(u))?{fen:f,mv,best:jgMove(f,jgUci(u)).san,other:mv.san}:null});
  const x=(own.length&&Math.random()<.5?jgAny(own):null)||master()||(own.length?jgAny(own):null);if(!x)return null;
  const w=jgSide(x.fen)==='w',v={m:vaB(x.mv.san),b:vaB(x.best)};
  return {...x,flip:!w,v:yes?'1':'0',opts:[['1',tx('J\'échange')],['0',tx('Je garde les pièces')]],arrow:[x.mv.from,x.mv.to],
   q:x.mv.piece==='q'?tx('Tu peux échanger les dames avec {m}. Tu le fais ?',v):x.mv.piece==='r'?tx('Tu peux échanger les tours avec {m}. Tu le fais ?',v):tx('Tu peux échanger des pièces mineures avec {m}. Tu le fais ?',v),
   why:yes?tx('L\'échange est le choix de Stockfish : {m}.',v):tx('{m} perd des chances de gain : Stockfish préfère {b}.',v)}},
 finale(){const want=jgAny([-1,0,0,1]),x=jgScan((p,k,G)=>{const E=p.e.slice(k,k+JG_STABLE);if(E.length<JG_STABLE||E.some(e=>e==null))return null;
   if(!(want?E.every(e=>want*e>=JG_WON):E.every(e=>Math.abs(e)<=JG_EVEN))||G.in_check()||phaseOf(G)!=='finale')return null;
   return {fen:G.fen(),e:p.e[k],k:want,best:p.b[k]?jgMove(G.fen(),jgUci(p.b[k]))?.san:null}})||jgScan((p,k,G)=>{const e=p.e[k],v=e>=JG_WON?1:e<=-JG_WON?-1:Math.abs(e)<=JG_EVEN?0:null;
   return v==null||G.in_check()||phaseOf(G)!=='finale'?null:{fen:G.fen(),e,k:v,best:p.b[k]?jgMove(G.fen(),jgUci(p.b[k]))?.san:null}});
  if(!x)return null;const p=Math.round(winPct(x.e))+PC,w=jgSide(x.fen)==='w';
  return {...x,flip:false,v:String(x.k),opts:[['1',tx('Les Blancs gagnent')],['0',tx('Équilibrée')],['-1',tx('Les Noirs gagnent')]],q:w?tx('Les Blancs jouent. Cette finale est-elle gagnée ?'):tx('Les Noirs jouent. Cette finale est-elle gagnée ?'),
   why:x.k>0?tx('Les Blancs sont gagnants ({p} de chances de gain).',{p}):x.k<0?tx('Les Noirs sont gagnants (il reste {p} de chances de gain aux Blancs).',{p}):tx('La finale est équilibrée ({p} de chances de gain pour les Blancs).',{p})}},
 compare(){const own=jgMine().filter(m=>m.wb-m.wa>=T.imp&&bare(m.best)!==bare(m.san));
  const mine=()=>own.length?(m=>({fen:m.fen,src:m,best:m.best,other:m.san,n:m.wb-m.wa}))(jgAny(own)):null;
  const x=(Math.random()<.5?mine():null)
   ||jgScan((p,k,G,moves)=>{const n=jgLoss(p,k,G.turn()),u=p.b[k];if(!u||u===moves[k]||n<T.imp)return null;const f=G.fen(),b=jgMove(f,jgUci(u)),o=jgMove(f,jgUci(moves[k]));return b&&o?{fen:f,best:b.san,other:o.san,n}:null})||mine();
  if(!x)return null;const first=Math.random()<.5,w=jgSide(x.fen)==='w',pair=first?[x.best,x.other]:[x.other,x.best];
  return {...x,flip:!w,pair,v:first?'A':'B',opts:[['A',tx('Position A')],['B',tx('Position B')]],
   q:w?tx('Tu as les Blancs, l\'adversaire va jouer. Quelle position préfères-tu ?'):tx('Tu as les Noirs, l\'adversaire va jouer. Quelle position préfères-tu ?'),
   why:tx('La position {v} est meilleure, de {n} points de chances de gain : elle vient de {b}, l\'autre de {o}.',{v:first?'A':'B',n:Math.round(x.n),b:vaB(x.best),o:vaB(x.other)})}}};
const T_GAP=T.err;

function jgNext(){const ex=jgExo();if(typeof Chess==='undefined')return;
 let q=null;for(let i=0;i<4&&!q;i++)q=JG_MAKE[ex]();
 jgCur={ex,...q,none:!q,done:false,sel:null,view:0,play:null};$('jgWhyOut').innerHTML='';jgSay('','');jgDraw()}
const jgSay=(cls,html)=>{$('jgFeedback').className='feedback '+cls;$('jgFeedback').innerHTML=html};
function jgDraw(){const c=jgCur,ex=c.ex,duo=ex==='compare'&&!c.none&&!c.play;
 $('jgEx').value=ex;$('jgGoal').textContent=JG_EX[ex][1];
 const H=jgRec().h.filter(x=>x[1]===ex).slice(-JG_RECENT),k=vaTopCause();
 $('jgStats').textContent=H.length?tx('{ok}/{n} justes récemment',{ok:H.filter(x=>x[2]).length,n:H.length}):'';
 $('jgAdvice').hidden=!k;if(k)$('jgAdvice').innerHTML=tx('Ta première cause d\'erreur dans « Écris ta variante » : {c}. Exercice conseillé : {e}.',{c:`<b>${VA_CAUSES[k][0]}</b>`,e:`<button class="linkbtn" id="jgGo">${VA_TRAIN[k]==='visu'?tx('Visualisation'):JG_EX[VA_TRAIN[k]][0]}</button>`});
 if(k)$('jgGo').onclick=()=>trainCause(k);
 $('jgDuo').classList.toggle('duo',duo);$('jgSide').hidden=!duo;$('jgLabA').hidden=!duo;
 $('jgCheck').hidden=c.none||ex!=='forces'||c.done;$('jgWhy').hidden=!c.done||!c.best||!!c.expl;$('jgNav').hidden=!c.play;
 $('jgNextBtn').textContent=c.done?tx('Question suivante →'):tx('Passer');
 $('jgAns').innerHTML=c.none||c.done?'':(c.opts||[]).map(([v,l])=>`<button data-v="${v}">${l}</button>`).join('');
 if(c.none){$('jgTitle').textContent=tx('Aucune position disponible pour cet exercice.');$('jgBoard').innerHTML='';return}
 $('jgTitle').innerHTML=c.q;
 $('jgBoard').classList.toggle('mini',ex!=='forces'||c.done);
 if(c.play){const G=vaPlay(c.play.fen,c.play.moves.slice(0,c.view)),l=c.play.moves[c.view-1];$('jgBoard').innerHTML=boardHTML(G,c.flip,{last:l?[l.from,l.to]:null});
  $('jgBack').disabled=!c.view;$('jgFwd').disabled=c.view>=c.play.moves.length;return}
 if(duo){['jgBoard','jgBoard2'].forEach((id,i)=>{const G=new Chess(c.fen),m=G.move(c.pair[i],{sloppy:true});$(id).innerHTML=boardHTML(G,c.flip,{last:[m.from,m.to],hint:c.done&&c.pair[i]===c.best?m.to:null})});return}
 const b=c.done&&ex!=='forces'&&ex!=='finale'&&c.best?jgMove(c.fen,c.best):null;
 $('jgBoard').innerHTML=boardHTML(new Chess(c.fen),c.flip,{sel:c.sel,arrow:b?[b.from,b.to]:!c.done&&c.arrow||null,zone:ex==='forces'&&c.done?[...new Set(Object.keys(c.list).filter(u=>!c.got[u]).map(u=>u.slice(2)))]:[]})}

function jgFinish(ok,html){const c=jgCur,r=jgRec();c.done=true;r.h=[...r.h,[Date.now(),c.ex,ok?1:0]].slice(-JG_HISTORY);r.t=Date.now();saveSrs();logAct('juger');
 jgSay(ok?'ok':'ko',`<b>${ok?tx('Juste.'):tx('Non.')}</b> ${html}`);jgDraw()}
$('jgEx').innerHTML=Object.entries(JG_EX).map(([k,[l]])=>`<option value="${k}">${l}</option>`).join('');
$('jgEx').addEventListener('change',e=>{const r=jgRec();r.ex=e.target.value;r.t=Date.now();saveSrs();jgNext()});
$('jgAns').addEventListener('click',e=>{const b=e.target.closest('[data-v]'),c=jgCur;if(b&&!c.done)jgFinish(b.dataset.v===c.v,c.why)});
const jgFound=c=>{const L=Object.values(c.got);return L.length?tx('Trouvés : {l}.',{l:L.map(vaB).join(', ')}):''};
$('jgBoard').addEventListener('click',e=>{const s=e.target.closest('.sq')?.dataset.sq,c=jgCur;if(!s||c.ex!=='forces'||c.done||c.none)return;
 const G=new Chess(c.fen),p=G.get(s);
 if(p&&p.color===G.turn()){c.sel=c.sel===s?null:s;return jgDraw()}
 if(!c.sel)return;const u=c.sel+s;c.sel=null;
 if(c.list[u]){c.got[u]=c.list[u];jgSay('',jgFound(c))}else jgSay('ko',tx('Ce n\'est ni un échec ni une prise possible.')+' '+jgFound(c));jgDraw()});
$('jgCheck').onclick=()=>{const c=jgCur;if(!c||c.done||c.ex!=='forces')return;const miss=Object.keys(c.list).filter(u=>!c.got[u]),best=c.best&&/[x+#]/.test(c.best);
 jgFinish(!miss.length,(miss.length?tx('Oubliés : {l}.',{l:miss.map(u=>vaB(c.list[u])).join(', ')}):tx('Rien d\'oublié : {n} coups forcés.',{n:Object.keys(c.list).length}))+(best?' '+tx('Le meilleur coup est dans cette liste : {b}.',{b:vaB(c.best)}):''))};
$('jgNextBtn').onclick=()=>jgNext();
$('jgWhy').onclick=()=>{const c=jgCur;if(!c?.done||c.expl)return;c.expl='calc';$('jgWhy').hidden=true;$('jgWhyOut').innerHTML=`<p class="muted">${tx('Stockfish cherche les variantes (quelques secondes)…')}</p>`;
 explainAll(c.fen,c.best,c.other).then(x=>{if(jgCur!==c)return;c.expl=x;$('jgWhyOut').innerHTML=explainHTML(x)})
 .catch(()=>{if(jgCur!==c)return;c.expl=null;$('jgWhyOut').innerHTML=`<p class="loss">${tx('Stockfish n\'a pas pu démarrer (connexion internet nécessaire).')}</p>`;jgDraw()})};
$('jgWhyOut').addEventListener('click',e=>{const b=e.target.closest('[data-line]'),c=jgCur;if(!b||!c?.expl?.best)return;
 const l=c.expl[b.dataset.line],G=new Chess(l.fen);c.play={fen:l.fen,moves:l.moves.map(s=>G.move(s))};c.view=1;jgDraw();$('jgBoard').scrollIntoView({block:'nearest'})});
$('jgBack').onclick=()=>{if(jgCur.view>0){jgCur.view--;jgDraw()}};
$('jgFwd').onclick=()=>{const c=jgCur;if(c.play&&c.view<c.play.moves.length){c.view++;jgDraw()}};
MODE_OPEN.juger=()=>{if(!jgCur)jgNext()};

/* ----- biais d'évaluation : trop optimiste ou trop pessimiste pour son camp ? ----- */
// Écart signé, en crans (5 crans de « Blancs nettement mieux » à « Noirs nettement mieux »), du point de vue du camp au trait :
// études (srs « et: », 3e élément {d, k: éléments de la position}) et variantes écrites (srs « va: », 5e élément)
const BIAS_MIN=10,BIAS_CTX_MIN=8,BIAS_RECENT=150;
function biasStat(xs){const n=xs.length,m=avg(xs)||0,sd=n>1?Math.sqrt(xs.reduce((t,x)=>t+(x-m)**2,0)/(n-1)):0;return {n,m,se:n?sd/Math.sqrt(n):0}}
function evalBias(){const A=[...studyAnswers().filter(h=>h[2]).map(h=>({t:h[0],d:h[2].d,k:h[2].k})),...vaHist().filter(h=>h[4]!=null).map(h=>({t:h[0],d:h[4],k:[]}))].sort((a,b)=>a.t-b.t).slice(-BIAS_RECENT);
 const all=biasStat(A.map(x=>x.d)),by={};A.forEach(x=>x.k.forEach(k=>(by[k]??=[]).push(x.d)));
 // situations où l'écart diffère nettement de celui des autres positions
 const ctx=Object.entries(by).map(([k,xs])=>{const s=biasStat(xs),o=biasStat(A.filter(x=>x.k.length&&!x.k.includes(k)).map(x=>x.d));return {k,...s,gap:s.m-o.m,lim:2*Math.hypot(s.se,o.se),on:o.n}})
  .filter(x=>x.n>=BIAS_CTX_MIN&&x.on>=BIAS_CTX_MIN&&Math.abs(x.gap)>=.3&&Math.abs(x.gap)>x.lim).sort((a,b)=>Math.abs(b.gap)-Math.abs(a.gap)).slice(0,4);
 return {A,all,sig:Math.abs(all.m)>=.15&&Math.abs(all.m)>2*all.se?Math.sign(all.m):0,ctx}}
function renderBias(){const {A,all,sig,ctx}=evalBias(),n=all.n,share=f=>Math.round(100*A.filter(f).length/n)+PC;
 if(n<BIAS_MIN){$('eBias').innerHTML=`<p class="muted">${txn(BIAS_MIN-n,'Encore {n} évaluation (étude ou variante écrite) pour mesurer ton biais.','Encore {n} évaluations (étude ou variante écrite) pour mesurer ton biais.')}</p>`;return}
 const v={x:fmt(Math.abs(all.m),1)};
 $('eBias').innerHTML=`<p><b>${sig>0?tx('Tu es trop optimiste : tu juges ton camp {x} cran au-dessus de Stockfish en moyenne.',v):sig<0?tx('Tu es trop pessimiste : tu juges ton camp {x} cran au-dessous de Stockfish en moyenne.',v):tx('Pas de biais net : tes erreurs vont dans les deux sens.')}</b></p>`
  +`<p class="muted">${tx('Sur {n} évaluations : {j} justes, {o} trop optimistes, {p} trop pessimistes.',{n,j:share(x=>!x.d),o:share(x=>x.d>0),p:share(x=>x.d<0)})}</p>`
  +(ctx.length?`<ul class="insights">${ctx.map(x=>`<li>${ctxLabel(x.k)} : ${x.gap>0?tx('tu surestimes ton camp ({n} positions).',{n:x.n}):tx('tu sous-estimes ton camp ({n} positions).',{n:x.n})}</li>`).join('')}</ul>`:'')
  +(sig?`<p class="note">${sig>0?tx('Avant de conclure, cherche le meilleur coup de l\'adversaire et ce qui ne va pas chez toi.'):tx('Avant de conclure, liste ce qui gêne l\'adversaire : ses faiblesses comptent autant que les tiennes.')}</p>`:'')}
renderBias();
