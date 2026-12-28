/* ---------- partie contre Stockfish : force limitée, jugement de tes coups, bilan ---------- */
// Utilisé par « Jouer la suite » (entraînement), les finales et l'explorateur d'ouvertures.
// Force limitée sans les gaffes de UCI_Elo : Stockfish à pleine force donne ses PLAY_MULTIPV meilleurs coups, et on en tire
// un au hasard (le meilleur le plus souvent) parmi ceux qui ne perdent pas plus de levelTol(elo) points de chances de gain.
// Marges calées sur ce que perdent en moyenne par coup de vrais joueurs Chess.com (parties de 10 et 15 min, 22 000 coups :
// 7 points vers 1100 Elo, 5 vers 1500, 4,4 vers 1900, 2,6 vers 2300), comparé au tirage sur 280 de leurs positions.
const PLAY_MULTIPV=10,PLAY_MS=2000,PRE_MS=1200;
const LEVEL_TOL=[[700,80],[900,68],[1100,55],[1300,42],[1500,36],[1700,31],[1900,27],[2100,22],[2300,14],[2500,9],[2800,3]];   // [Elo, marge en points de chances de gain]
function levelTol(elo){const L=LEVEL_TOL;if(elo<=L[0][0])return L[0][1];
 for(let i=1;i<L.length;i++)if(elo<=L[i][0]){const [a,ta]=L[i-1],[b,tb]=L[i];return ta+(tb-ta)*(elo-a)/(b-a)}
 return L[L.length-1][1]}
function pickMove(res,elo){const L=res.lines||[];if(!elo||L.length<2)return res;
 const tol=levelTol(elo),top=winPct(L[0].score),ok=L.map(l=>({l,loss:top-winPct(l.score)})).filter(x=>x.loss<=tol);
 const ws=ok.map(x=>Math.exp(-3*x.loss/tol));let r=Math.random()*ws.reduce((a,b)=>a+b,0),i=0;
 while(i<ok.length-1&&(r-=ws[i])>0)i++;
 const u=ok[i].l.u;return {...res,from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}}
// Réponse de Stockfish (elo null : pleine force). after = score de la position avant sa réponse, de son point de vue :
// c'est l'évaluation de ton coup, que judgeMove() compare au meilleur.
function engineReply(fen,elo,ms=PLAY_MS){
 return Engine.move(fen,ms,{multipv:elo?PLAY_MULTIPV:1}).then(raw=>({...pickMove(raw,elo),after:raw.lines?.length?raw.lines[0].score:raw.score}))}
// Analyse à pleine force d'une position où c'est à toi, une fois par position (cache : objet de la partie) : sert à la barre
// d'évaluation et au jugement de ton coup. Lancée dès que la position s'affiche, elle tourne pendant que tu réfléchis.
function preEval(cache,fen){return cache[fen]||(cache[fen]=Engine.move(fen,PRE_MS).catch(()=>null))}
// Score de la position après ton coup quand la partie est finie (du point de vue de l'adversaire) : mat ou nulle
const terminalScore=G=>G.in_checkmate()?-1000:0;

// Ton coup jugé : chances de gain avec le meilleur coup (pre = preEval de la position d'avant) et après ton coup (after).
// Mêmes seuils que l'analyse de tes parties. fen = position avant ton coup, mv = coup chess.js.
function judgeMove(pre,fen,mv,after){
 const before=winPct(pre.score),now=Math.min(before,winPct(-after)),same=pre.from===mv.from&&pre.to===mv.to,loss=same?0:before-now;
 let best='';try{best=new Chess(fen).move({from:pre.from,to:pre.to,promotion:pre.promotion||'q'}).san}catch(e){}
 const [n,side]=[fen.split(' ')[5],fen.split(' ')[1]];
 const v=after===-1000&&mv.san.endsWith('#')?'mat':same?'best':loss<3?'bon':loss<T.imp?'ok':loss<T.err?'imp':loss<T.gaf?'err':'gaf';
 return {san:mv.san,no:n+(side==='w'?'.':'...'),v,loss,best,before,now,bad:loss>=T.imp}}
const JUDGE_WORD={mat:()=>tx('échec et mat'),best:()=>tx('meilleur coup'),bon:()=>tx('bon coup'),ok:()=>tx('correct'),imp:()=>tx('imprécision'),err:()=>tx('erreur'),gaf:()=>tx('gaffe')};
function judgeHTML(j,retake=true){const m=`<b>${esc(j.san)}</b>`,b=`<b>${esc(j.best)}</b>`,v={m,b,a:Math.round(j.before)+PC,c:Math.round(j.now)+PC};
 return j.v==='mat'?tx('✓ {m} : échec et mat.',v):j.v==='best'?tx('✓ {m} : le meilleur coup selon Stockfish.',v)
  :j.v==='bon'?tx('✓ {m} : bon coup. Stockfish préférait de très peu {b}.',v)
  :j.v==='ok'?tx('{m} : correct, mais {b} était un peu mieux (tes chances de gain passent de {a} à {c}).',v)
  :(j.v==='imp'?tx('{m} : imprécision, tes chances de gain passent de {a} à {c}. Meilleur coup : {b}.',v)
   :j.v==='err'?tx('{m} : erreur, tes chances de gain passent de {a} à {c}. Meilleur coup : {b}.',v)
   :tx('{m} : gaffe, tes chances de gain passent de {a} à {c}. Meilleur coup : {b}.',v))+(retake?' '+tx('◀ pour reprendre ton coup.'):'')}
// Bilan : log = {nombre de demi-coups après ton coup: jugement} ; seuls comptent les coups encore dans la partie (un coup
// repris puis rejoué remplace l'ancien). Les coups à revoir sont listés.
function judgeRecap(log,history){
 const L=Object.keys(log).map(Number).filter(k=>k<=history.length&&history[k-1]===log[k].san).sort((a,b)=>a-b).map(k=>log[k]);
 if(!L.length)return '';
 const bad=L.filter(j=>j.bad);
 return `<div class="recap">${txn(L.length,'{n} coup jugé par Stockfish','{n} coups jugés par Stockfish')} · ${bad.length?txn(bad.length,'{n} à revoir :','{n} à revoir :'):tx('aucun à revoir.')}`
  +(bad.length?'<ul>'+bad.map(j=>`<li>${tx('{no} {m} : {v}, {l} de chances de gain perdus. Meilleur coup : {b}.',{no:j.no,m:`<b>${esc(j.san)}</b>`,v:JUDGE_WORD[j.v](),l:Math.round(j.loss)+PC,b:`<b>${esc(j.best)}</b>`})}</li>`).join('')+'</ul>':'')+'</div>'}
