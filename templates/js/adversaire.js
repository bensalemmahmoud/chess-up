/* ---------- préparer un adversaire ---------- */
// Ses parties publiques récentes, téléchargées depuis le navigateur (les API Chess.com et Lichess l'autorisent).
const OPP_MAX=150;   // parties analysées au maximum
const MATCHUP_MIN=5; // parties minimum, de chaque côté, pour comparer une ouverture
const OPP_CADENCES={chesscom:['rapid','blitz','bullet','daily'],lichess:['rapid','blitz','bullet','classical','correspondence','ultraBullet']};
const FAMILY_WORDS=['Defense','Opening','Game','Gambit','Attack','System','Countergambit'];
function openingFamily(name){   // même règle que opening_family() côté Python
 const v=name.split(':')[0].split(/\s*\.\.\.|\s+\d/)[0].trim().replace(/\s+(with|and)$/,'').replace('Caro Kann','Caro-Kann'),w=v.split(/\s+/);
 for(let i=0;i<w.length;i++)if(FAMILY_WORDS.includes(w[i])){let j=i+1;if(['Accepted','Declined'].includes(w[j]))j++;return w.slice(0,j).join(' ')}
 return w.slice(0,3).join(' ')||name}
const pgnMoves=pgn=>pgn.replace(/\[[^\]]*\]|\{[^}]*\}|\([^)]*\)|\$\d+/g,' ').split(/\s+/).map(t=>t.replace(/^\d+\.+/,'')).filter(t=>t&&!['1-0','0-1','1/2-1/2','*'].includes(t));
const COLOR_LABEL={Blancs:tx('Blancs'),Noirs:tx('Noirs')};   // couleur affichée (la valeur reste 'Blancs'/'Noirs')
const DRAWS=['agreed','stalemate','repetition','insufficient','50move','timevsinsufficient'];

async function fetchChesscom(user,cadence){
 const r=await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`);
 if(r.status===404||r.status===410)throw new Error(tx('Joueur introuvable sur Chess.com.'));if(!r.ok)throw new Error(tx('Chess.com ne répond pas ({s}).',{s:r.status}));
 const archives=(await r.json()).archives||[],out=[];
 for(const url of archives.slice(-4).reverse()){if(out.length>=OPP_MAX)break;
  const games=(await (await fetch(url)).json()).games||[];
  games.filter(g=>g.time_class===cadence&&g.rules==='chess').reverse().forEach(g=>{
   const white=g.white.username.toLowerCase()===user.toLowerCase(),me=white?g.white:g.black,eco=(g.pgn.match(/\[ECOUrl "([^"]+)"\]/)||[])[1]||g.eco||'';
   out.push({white,pts:me.result==='win'?1:DRAWS.includes(me.result)?.5:0,fin:me.result==='win'?(white?g.black:g.white).result:me.result,rating:me.rating,
    opp:(white?g.black:g.white).username,opening:openingFamily(eco.split('/').pop().replace(/-+/g,' ')||tx('Inconnue')),moves:pgnMoves(g.pgn).slice(0,20),date:g.end_time*1000})})}
 return out.slice(0,OPP_MAX)}

async function fetchLichess(user,cadence){
 const r=await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${OPP_MAX}&perfType=${cadence}&opening=true`,{headers:{Accept:'application/x-ndjson'}});
 if(r.status===404)throw new Error(tx('Joueur introuvable sur Lichess.'));if(!r.ok)throw new Error(tx('Lichess ne répond pas ({s}).',{s:r.status}));
 return (await r.text()).split('\n').filter(Boolean).map(l=>JSON.parse(l)).filter(g=>g.variant==='standard'&&g.moves).map(g=>{
  const white=(g.players.white.user||{}).id===user.toLowerCase(),me=white?g.players.white:g.players.black,them=white?g.players.black:g.players.white;
  const fin={mate:'checkmated',resign:'resigned',outoftime:'timeout',timeout:'abandoned'}[g.status]||g.status;
  return {white,pts:!g.winner?.5:(g.winner==='white')===white?1:0,fin,rating:me.rating,opp:(them.user||{}).name||tx('Anonyme'),
   opening:openingFamily((g.opening||{}).name||tx('Inconnue')),moves:g.moves.split(' ').slice(0,20),date:g.lastMoveAt}})}

function oppTable(rows,label){
 return `<table><tr><th>${label}</th><th class="num">${tx('Parties')}</th><th class="num">${tx('Son score')}</th></tr>${rows.map(([k,l])=>{const s=100*l.reduce((t,g)=>t+g.pts,0)/l.length;
  return `<tr><td>${esc(k)}</td><td class="num">${l.length}</td><td class="num ${s>=60?'loss':s<=40?'win':''}">${fmt(s,0)}${PC}</td></tr>`}).join('')||'<tr><td colspan="3" class="empty">—</td></tr>'}</table>`}
const groupBy=(list,f)=>Object.entries(list.reduce((o,g)=>{const k=f(g);if(k)(o[k]??=[]).push(g);return o},{})).sort((a,b)=>b[1].length-a[1].length);

/* Tes ouvertures face aux siennes. Ses parties avec une couleur sont comparées aux tiennes avec l'autre, par famille d'ouverture.
   Avantage = (ton score − ta moyenne avec cette couleur) − (son score − sa moyenne avec la sienne) ; au-delà de 2 écarts-types
   (hasard des deux échantillons), l'ouverture est à viser (1) ou à éviter (−1), sinon 0. `sig` null : tu ne l'as presque jamais jouée. */
const familyKey=name=>openingFamily(name).normalize('NFD').toLowerCase().replace(/[^a-z]/g,'');   // Chess.com : « Queens Gambit », Lichess : « Queen's Gambit »
const meanPts=l=>l.reduce((t,g)=>t+g.pts,0)/l.length;
function commonLine(list){const out=[];let l=list;   // coups communs à au moins 60 % de ses parties dans cette ouverture
 for(let i=0;i<10;i++){const top=groupBy(l,g=>g.moves[i])[0];if(!top||top[1].length<.6*list.length)break;out.push(top[0]);l=top[1]}
 return out.map((m,i)=>i%2?m:(i/2+1)+'.'+m).join(' ')}
function matchups(games,mine){const rows=[];
 for(const col of ['Blancs','Noirs']){const his=games.filter(g=>g.white===(col==='Noirs')),my=mine.filter(g=>g.couleur===col&&g.famille);
  if(!his.length)continue;const mh=meanPts(his),mm=my.length?meanPts(my):null;
  for(const [k,l] of groupBy(his,g=>familyKey(g.opening))){if(l.length<MATCHUP_MIN)continue;
   const m=my.filter(g=>familyKey(g.famille)===k),row={col,name:l[0].opening,line:commonLine(l),games:l,share:l.length/his.length,hn:l.length,hs:meanPts(l),mn:m.length,ms:m.length?meanPts(m):null,sig:null,adv:null};
   if(m.length>=MATCHUP_MIN){row.adv=(row.ms-mm)-(row.hs-mh);
    const se=Math.sqrt(Math.max(mm*(1-mm),.05)/m.length+Math.max(mh*(1-mh),.05)/l.length);row.sig=Math.abs(row.adv)>2*se?Math.sign(row.adv):0}
   rows.push(row)}}
 return rows.sort((a,b)=>a.col.localeCompare(b.col)||b.share-a.share)}
function matchupHTML(rows){
 const VERDICT={1:`<span class="win">${tx('À viser')}</span>`,'-1':`<span class="loss">${tx('À éviter')}</span>`,0:`<span class="muted">${tx('Pas d\'écart net')}</span>`,null:tx('À préparer')};
 return `<section class="panel" id="oppMatch"><h2>${tx('Tes ouvertures face aux siennes')}</h2><p class="sub">${tx('Les ouvertures qu\'il joue, avec ton score et le sien. Toutes tes parties de ce rapport comptent, quelle que soit la cadence.')}</p>
  <div class="tablewrap"><table><tr><th>${tx('Ta couleur')}</th><th>${tx('Ouverture')}</th><th>${tx('Verdict')}</th><th class="num">${tx('Il la joue')}</th><th class="num">${tx('Ton score')}</th><th class="num">${tx('Son score')}</th></tr>${rows.map((r,i)=>`<tr data-sig="${r.sig}"><td>${COLOR_LABEL[r.col]}</td><td>${esc(r.name)}<br><span class="muted">${esc(r.line)}</span></td><td>${VERDICT[r.sig]}<br><button class="ctgo" data-ct="${i}">${tx('S\'entraîner')}</button></td><td class="num">${fmt(100*r.share,0)}${PC}</td><td class="num">${r.mn?fmt(100*r.ms,0)+PC:'—'} <span class="muted">(${r.mn})</span></td><td class="num">${fmt(100*r.hs,0)}${PC} <span class="muted">(${r.hn})</span></td></tr>`).join('')||`<tr><td colspan="6" class="empty">${tx('Aucune ouverture avec au moins {n} de ses parties.',{n:MATCHUP_MIN})}</td></tr>`}</table></div>
  <p class="note">${tx('Entre parenthèses : le nombre de parties. « À viser » : tu y marques plus que d\'habitude et lui moins, au-delà du hasard ; « À éviter » : l\'inverse. « À préparer » : il la joue, mais tu as moins de {n} parties dedans.',{n:MATCHUP_MIN})}</p></section>`}

async function analyseOpponent(){const user=$('oppUser').value.trim(),site=$('oppSite').value,cadence=$('oppCad').value;if(!user)return;
 $('oppGo').disabled=true;ct=null;$('oppOut').innerHTML=`<p class="muted">${tx('Téléchargement des parties…')}</p>`;
 try{const games=await (site==='lichess'?fetchLichess(user,cadence):fetchChesscom(user,cadence));
  if(!games.length)throw new Error(tx('Aucune partie {c} récente pour {u}.',{c:cadence,u:user}));
  const sc=100*games.reduce((t,g)=>t+g.pts,0)/games.length,lost=games.filter(g=>g.pts===0),asW=games.filter(g=>g.white),asB=games.filter(g=>!g.white);
  const onTime=lost.filter(g=>g.fin==='timeout').length,resigns=lost.filter(g=>g.fin==='resigned').length;
  const h2h=D.site===site?D.games.filter(g=>g.adversaire.toLowerCase()===user.toLowerCase()):[],h=score(h2h);
  const weak=[...groupBy(asW,g=>g.opening).map(([k,l])=>['Blancs',k,l]),...groupBy(asB,g=>g.opening).map(([k,l])=>['Noirs',k,l])]
   .filter(([,,l])=>l.length>=3).map(([c,k,l])=>({c,k,n:l.length,s:100*l.reduce((t,g)=>t+g.pts,0)/l.length})).sort((a,b)=>a.s-b.s);
  const tips=[];
  weak.filter(w=>w.s<=45).slice(0,3).forEach(w=>tips.push(tx('Il est en difficulté dans la <b>{o}</b> avec les {c} : {s} sur {n} parties.',{o:esc(w.k),c:COLOR_LABEL[w.c],s:fmt(w.s,0)+PC,n:w.n})));
  weak.filter(w=>w.s>=65).slice(-2).forEach(w=>tips.push(tx('À éviter : la <b>{o}</b>, où il marque {s} avec les {c} ({n} parties).',{o:esc(w.k),c:COLOR_LABEL[w.c],s:fmt(w.s,0)+PC,n:w.n})));
  if(lost.length>=5&&onTime/lost.length>=.25)tips.push(tx('Il perd souvent au temps ({p} de ses défaites) : garde des positions complexes et ta pendule.',{p:fmt(100*onTime/lost.length,0)+PC}));
  if(lost.length>=5&&resigns/lost.length>=.6)tips.push(tx('Il abandonne volontiers ({p} de ses défaites) : un avantage net suffit souvent.',{p:fmt(100*resigns/lost.length,0)+PC}));
  const firstW=groupBy(asW,g=>g.moves[0]),vsE4=groupBy(asB.filter(g=>g.moves[0]==='e4'),g=>g.moves[1]),vsD4=groupBy(asB.filter(g=>g.moves[0]==='d4'),g=>g.moves[1]);
  const rows=matchups(games,D.games),share=(l,n)=>l.slice(0,3).map(([k,x])=>`${esc(k)} ${fmt(100*x.length/n,0)}${PC}`).join(' · ')||'—';
  $('oppOut').innerHTML=`<div class="grid">
   <div class="kpi"><div class="label">${tx('Parties {c} analysées',{c:esc(cadence)})}</div><div class="value">${games.length}</div><div class="hint">${tx('les plus récentes')}</div></div>
   <div class="kpi"><div class="label">${tx('Elo actuel')}</div><div class="value">${games[0].rating||'—'}</div><div class="hint">${site==='lichess'?'Lichess':'Chess.com'}</div></div>
   <div class="kpi"><div class="label">${tx('Son score')}</div><div class="value">${fmt(sc,0)}${PC}</div><div class="hint">${tx('{w} avec les Blancs · {b} avec les Noirs',{w:asW.length,b:asB.length})}</div></div>
   <div class="kpi"><div class="label">${tx('Contre toi')}</div><div class="value">${h2h.length?vnd(h):'—'}</div><div class="hint">${h2h.length?tx('tes victoires-nulles-défaites'):tx('aucune partie dans ce rapport')}</div></div></div>
  <section class="panel"><h2>${tx('Points à exploiter')}</h2><ul class="insights">${tips.map(t=>`<li>${t}</li>`).join('')||`<li class="muted">${tx('Pas de faiblesse nette sur cet échantillon.')}</li>`}</ul>
   <p class="note">${tx('Premier coup avec les Blancs : {l}',{l:share(firstW,asW.length)})}<br>${tx('Contre 1.e4 : {l}',{l:share(vsE4,vsE4.reduce((t,[,l])=>t+l.length,0))})}<br>${tx('Contre 1.d4 : {l}',{l:share(vsD4,vsD4.reduce((t,[,l])=>t+l.length,0))})}</p></section>
  ${matchupHTML(rows)}
  ${contreHTML(games,rows)}
  <div class="charts"><section class="panel"><h2>${tx('Ses ouvertures avec les Blancs')}</h2><div class="tablewrap">${oppTable(groupBy(asW,g=>g.opening).slice(0,12),tx('Ouverture'))}</div></section>
   <section class="panel"><h2>${tx('Ses ouvertures avec les Noirs')}</h2><div class="tablewrap">${oppTable(groupBy(asB,g=>g.opening).slice(0,12),tx('Ouverture'))}</div></section></div>
  <p class="note">${tx('Score de ton adversaire : en rouge ses points forts ({a} ou plus), en vert ses points faibles ({b} ou moins). Sous 10 parties, ce sont des pistes plutôt que des certitudes.',{a:'60'+PC,b:'40'+PC})}</p>`}
 catch(err){$('oppOut').innerHTML=`<p class="loss">${esc(err.message||tx('Téléchargement impossible.'))}</p>`}
 finally{$('oppGo').disabled=false}}

function initOpponent(){const setCads=()=>{const sel=$('oppCad'),prev=sel.value||$('fCadence').value||'rapid';sel.innerHTML='';
  OPP_CADENCES[$('oppSite').value].forEach(c=>sel.add(new Option(c,c)));sel.value=OPP_CADENCES[$('oppSite').value].includes(prev)?prev:'rapid'};
 $('oppSite').value=D.site||'chesscom';setCads();$('oppSite').addEventListener('change',setCads);
 $('oppGo').addEventListener('click',analyseOpponent);$('oppUser').addEventListener('keydown',e=>{if(e.key==='Enter')analyseOpponent()})}
