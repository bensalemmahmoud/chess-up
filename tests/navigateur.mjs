// Scénarios du dashboard dans Edge ou Chrome sans fenêtre, pilotés par le protocole DevTools (Node 22+ : WebSocket intégré).
// Usage : node tests/navigateur.mjs <page.html> <navigateur>   (lancé par tests/test_dashboard.py)
// Chaque scénario est exécuté dans la page ; il échoue s'il lève une erreur. Toute exception JS de la page fait aussi
// échouer l'ensemble. SANS_MOTEUR=1 saute les scénarios qui chargent Stockfish depuis le CDN ; CAPTURES=<dossier>
// y enregistre une capture d'écran après chaque scénario.
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const [html, exe] = process.argv.slice(2);
const MOTEUR = !process.env.SANS_MOTEUR;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(f, ms, what) {
  const t0 = Date.now();
  for (;;) { const v = await f(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('attente dépassée : ' + what); await sleep(100); }
}

// Connexion DevTools : requêtes numérotées, événements par méthode
function cdp(url) {
  const ws = new WebSocket(url), pending = new Map(), handlers = [];
  let id = 0;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const {res, rej} = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else handlers.forEach(h => h(m));
  };
  const open = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  return {open, on: h => handlers.push(h), close: () => ws.close(),
    send: (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, {res, rej}); ws.send(JSON.stringify({id: n, method, params})); })};
}

// Aides injectées dans la page
const HELPERS = `window.__t={
 wait:(f,ms=5000,what='condition')=>new Promise((res,rej)=>{const t0=Date.now();(function loop(){let v;try{v=f()}catch(e){}
  if(v)return res(v);if(Date.now()-t0>ms)return rej(new Error('attente dépassée : '+what));setTimeout(loop,100)})()}),
 sq:(board,s)=>{const el=document.querySelector('#'+board+' [data-sq="'+s+'"]');if(!el)throw new Error('case introuvable : '+s);el.click()},
 move:(board,from,to)=>{__t.sq(board,from);__t.sq(board,to)},
 ok:(c,msg)=>{if(!c)throw new Error(msg)},
 text:id=>document.getElementById(id).textContent};`;

// Fausse API Chess.com pour l'onglet Adversaire : avec les Noirs, 20 Italiennes perdues, 20 Siciliennes gagnées et 6 Françaises
// nulles ; avec les Blancs, 8 Gambits dame nuls. (Les parties du joueur de test : des Italiennes, 50 % avec les Blancs.)
const FAUX_ADVERSAIRE = `
    const mk=(n,white,res,url,pgn)=>Array.from({length:n},(_,i)=>{const me={username:'Rival',result:res,rating:1600},them={username:'x'+i,result:res==='win'?'resigned':res==='agreed'?'agreed':'win',rating:1600};
      return {time_class:'rapid',rules:'chess',end_time:1780000000+i,white:white?me:them,black:white?them:me,pgn:'[ECOUrl "https://www.chess.com/openings/'+url+'"]\\n\\n'+pgn+' 1-0'}});
    const games=[...mk(20,false,'resigned','Italian-Game','1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5'),...mk(20,false,'win','Sicilian-Defense-Open','1. e4 c5 2. Nf3 d6'),
      ...mk(6,false,'agreed','French-Defense','1. e4 e6 2. d4 d5'),...mk(8,true,'agreed','Queens-Gambit-Declined','1. d4 d5 2. c4 e6')];
    const vrai=window.fetch;window.fetch=async u=>({ok:true,status:200,json:async()=>/archives$/.test(u)?{archives:['https://exemple.invalid/a']}:{games}});
    showTab('adversaire');$('oppSite').value='chesscom';$('oppSite').dispatchEvent(new Event('change'));$('oppCad').value='rapid';$('oppUser').value='rival';
    try{await analyseOpponent()}finally{window.fetch=vrai}
    await __t.wait(()=>$('oppMatch'),3000,'tableau des ouvertures : '+__t.text('oppOut').slice(0,120));`;

// Faux Stockfish : tout est égal, sauf les positions de `cas` {premiers champs du FEN: {score, u}} ; premier coup légal sinon
const FAUX_MOTEUR = `
    const vrai=Engine.move,cas={};Engine.move=async fen=>{const G=new Chess(fen),m=G.moves({verbose:true}).find(x=>!x.captured)||G.moves({verbose:true})[0];
      const x=cas[fen.split(' ').slice(0,2).join(' ')]||{},u=x.u||m.from+m.to;return {from:u.slice(0,2),to:u.slice(2,4),score:x.score||0,mate:null,pv:x.pv||[u],lines:[{u,score:x.score||0}]}};
    const ecrit=async(m,cand,line,alt,ev)=>{vaQueue=[m];vaNext();$('vaCand').value=cand;$('vaLine').value=line;$('vaAlt').value=alt||'';vaCur.ev=ev;await vaCorrect();return vaCur.cause};
    const apres=(fen,...S)=>{const G=new Chess(fen);S.forEach(x=>{if(!G.move(x))throw new Error('coup de test : '+x)});return G.fen().split(' ').slice(0,2).join(' ')};
    const m=D.moments[1],suite='4...d5 5.exd5 Ca5 6.Fb5+ c6';`;

const SCENARIOS = [
  ['tous les onglets s\'affichent', false, `
    const tabs=[...document.querySelectorAll('.tab')].map(t=>t.dataset.tab);__t.ok(tabs.length>3,'onglets introuvables');
    for(const t of tabs){showTab(t);await new Promise(r=>setTimeout(r,80))}
    return tabs.length+' onglets'`],
  ['entraînement : indice en deux temps, puis le coup', false, `
    showTab('entrainement');setMode('coup');await __t.wait(()=>cur,3000,'position');
    const c=cur,b=c.best;__t.ok($('tHint').textContent==='Indice'&&!$('tHint').disabled,'bouton Indice');
    $('tHint').click();__t.ok(document.querySelector('#board .sq.hint')?.dataset.sq===b.from,'case de la pièce surlignée');
    __t.ok(!document.querySelector('#board svg.arrow'),'pas encore de flèche');__t.ok($('tHint').textContent==='Montrer le coup','second indice');
    $('tHint').click();__t.ok(document.querySelector('#board svg.arrow'),'flèche du coup');__t.ok($('tHint').disabled,'plus d\\'indice');
    __t.move('board',b.from,b.to);__t.ok(c.done&&/avec l'indice/.test(__t.text('tFeedback')),'coup validé avec l\\'indice : '+__t.text('tFeedback'));
    __t.ok((srs[cardId(c.m)]||{}).b===0,'la boîte ne monte pas');
    __t.ok(!$('tLevelBox').hidden&&$('tLevel').value==='obj','choix du niveau, objectif par défaut');
    return b.san`],
  ['entraînement : meilleur coup de Stockfish une fois l\'exercice fini', true, `
    const c=cur;__t.ok(c.done&&!$('tHint').disabled,'indice disponible');$('tHint').click();
    await __t.wait(()=>/Stockfish joue/.test(__t.text('tFeedback')),120000,'indice de Stockfish');
    __t.ok(document.querySelector('#board svg.arrow'),'flèche');__t.ok($('tHint').disabled,'un seul indice par position');
    __t.ok(Engine.version===17,'Stockfish 17 chargé (version : '+Engine.version+')');
    return __t.text('tFeedback')`],
  ['partie contre Stockfish au niveau de l\'objectif, avec barre d\'évaluation et indice', true, `
    const c=cur;$('tPlay').click();__t.ok(c.pv&&!$('tEval').hidden,'barre d\\'évaluation affichée');
    await __t.wait(()=>c.game.turn()===c.color&&!c.locked,60000,'réponse de Stockfish');
    __t.ok(c.pv.win!=null&&/\\d+ %/.test($('tEval').textContent),'chances de gain : '+$('tEval').textContent);
    __t.ok($('tEval').firstElementChild.style.width===Math.round(c.pv.win)+'%','barre remplie à '+Math.round(c.pv.win)+' %');
    $('tHint').click();await __t.wait(()=>c.eh?.to,60000,'indice pendant la partie');
    const n=c.game.history().length;__t.move('board',c.eh.from,c.eh.to);__t.ok(c.game.history().length===n+1,'coup de l\\'indice joué');
    await __t.wait(()=>c.game.turn()===c.color&&!c.locked||c.pv.over,60000,'deuxième réponse');
    __t.ok(c.judge&&['best','bon','ok','mat'].includes(c.judge.v),'coup de l\\'indice jugé bon : '+(c.judge&&c.judge.v));
    __t.ok(__t.text('tFeedback').includes(c.judge.san),'jugement en tête du message : '+__t.text('tFeedback').slice(0,80));
    const fb=__t.text('tFeedback');$('tPlay').click();
    __t.ok(/Partie arrêtée/.test(__t.text('tFeedback'))&&/jugé par Stockfish/.test(__t.text('tFeedback')),'bilan à l\\'arrêt : '+__t.text('tFeedback'));
    return $('tEval').textContent+' · '+fb.slice(0,80)`],
  ['force limitée : jamais un coup hors de la marge du niveau', false, `
    const res={from:'e2',to:'e4',score:50,lines:[{u:'e2e4',score:50},{u:'d2d4',score:40},{u:'g1f3',score:20},{u:'a2a3',score:-200},{u:'h2h4',score:-600}]};
    const n=e=>{const s=new Set();for(let i=0;i<400;i++){const r=pickMove(res,e);s.add(r.from+r.to)}return s};
    const m=n(2500),d=n(1320);__t.ok(!m.has('a2a3')&&!m.has('h2h4')&&m.has('e2e4'),'niveau maître : '+[...m]);
    __t.ok(!d.has('h2h4')&&d.size>=3,'niveau 1320 : plusieurs coups, jamais le coup qui perd 60 points : '+[...d]);
    const L=LEVELS.map(l=>l[0]+':'+l[1]);__t.ok(LEVELS.filter(l=>/^m\\d/.test(l[0])).length===3&&LEVELS.find(l=>l[0]==='m200')[1]<LEVELS.find(l=>l[0]==='moi')[1],'niveaux plus faciles : '+L);
    __t.ok(pickMove(res,null)===res,'pleine force : le meilleur coup');
    __t.ok(levelTol(2500)<levelTol(1900)&&levelTol(1900)<levelTol(1320),'marge décroissante avec l\\'Elo');
    const j=judgeMove({from:'e2',to:'e4',score:50},'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',{from:'h2',to:'h4',san:'h4'},600);
    __t.ok(j.v==='gaf'&&j.best==='e4'&&j.no==='1.'&&j.bad,'coup jugé : '+JSON.stringify(j));
    __t.ok(/h4.*gaffe.*e4/.test(judgeHTML(j).replace(/<[^>]+>/g,'')),'phrase du jugement');
    __t.ok(/1 à revoir/.test(judgeRecap({1:j},['h4']))&&judgeRecap({1:j},['d4'])==='','bilan : coups encore dans la partie seulement');
    return [...m].join(' ')+' / '+[...d].join(' ')`],
  ['ouvertures : partie contre Stockfish, coup jugé, ◀, jouer l\'adversaire, bilan', true, `
    showTab('diagnostic');goSection('secOuvertures');repCut(0);$('repPlay').click();
    __t.ok(rp&&!$('repGame').hidden&&$('repExplore').hidden&&$('repBoard').classList.contains('playing'),'partie ouverte');
    __t.ok($('repLevel').value===$('tLevel').value,'même niveau que « Jouer la suite »');
    await __t.wait(()=>rp.win!=null&&!rp.busy,60000,'analyse de la position de départ');__t.ok(!$('repEval').hidden,'barre d\\'évaluation');
    __t.move('repBoard','e2','e4');__t.ok(rp.busy,'Stockfish réfléchit');
    await __t.wait(()=>!rp.busy&&rp.G.turn()==='w'&&rp.judge,60000,'réponse et jugement');
    __t.ok(!$('repFb').hidden&&__t.text('repFb').includes('e4'),'jugement sous l\\'échiquier : '+__t.text('repFb'));
    __t.ok(rp.G.history().length===2,'Stockfish a répondu');$('repBack').click();
    __t.ok(rp.G.history().length===0&&rp.redo.length===2&&!rp.judge,'◀ reprend ton coup');$('repFwd').click();__t.ok(rp.G.history().length===2,'▶ le rejoue');
    $('repSwap').click();__t.ok(rp.swap&&$('repLevel').parentElement.hidden,'tu joues l\\'adversaire');
    await __t.wait(()=>!rp.busy&&rp.G.turn()==='b'&&rp.arrow,60000,'réponse de Stockfish avec ta couleur');
    __t.ok(document.querySelector('#repBoard svg.arrow')&&/flèche/.test(__t.text('repFb')),'sa réponse en flèche : '+__t.text('repFb'));
    __t.ok(document.querySelector('#repBoard .sq').dataset.sq==='h1','échiquier tourné vers le camp que tu joues');
    $('repStop').click();__t.ok(!rp&&!$('repExplore').hidden&&/Partie arrêtée/.test(__t.text('repFb'))&&/jugé par Stockfish/.test(__t.text('repFb')),'bilan : '+__t.text('repFb'));
    repCut(0);__t.ok($('repFb').hidden,'bilan effacé en explorant');
    return __t.text('repGamePath')||'ok'`],
  ['étude : indice puis coup montré, note plafonnée', false, `
    setMode('etude');await __t.wait(()=>eCur,3000,'position d\\'étude');
    document.querySelector('#eBody [data-ev]').click();if(eCur.step==='why')document.querySelector('#eBody [data-why]').click();
    $('eValidate').click();__t.ok(eCur.result,'énoncés validés');startMove();   // la menace (Stockfish) est sautée
    __t.ok($('eHint')?.textContent==='Indice','bouton Indice');$('eHint').click();
    __t.ok(document.querySelector('#eBoard .sq.hint')?.dataset.sq===eCur.bestMv.from,'pièce surlignée');
    $('eHint').click();__t.ok(document.querySelector('#eBoard svg.arrow')&&!$('eHint'),'flèche, plus d\\'indice');
    const b=eCur.bestMv;__t.move('eBoard',b.from,b.to);
    __t.ok(eCur.move?.grade===0,'note plafonnée à 0 avec le coup montré');return b.san`],
  ['deviner le coup : indice de la pièce', false, `
    setMode('devine');await __t.wait(()=>dCur,3000,'partie à deviner');const c=dCur,from=c.moves[c.ply].slice(0,2);
    __t.ok(!$('dHint').hidden&&!$('dHint').disabled,'bouton Indice');$('dHint').click();
    __t.ok(document.querySelector('#dBoard .sq.hint')?.dataset.sq===from&&$('dHint').disabled,'pièce du joueur fort surlignée');
    const u=c.moves[c.ply];__t.move('dBoard',u.slice(0,2),u.slice(2,4));
    __t.ok(c.shown&&c.r.f===0&&c.r.n===1,'trouvé avec l\\'indice : pas compté comme trouvé');return u`],
  ['cours : structure prioritaire, échiquier, vidéo, erreurs et partie de maître à rejouer', false, `
    setMode('cours');await __t.wait(()=>coKey,3000,'cours');
    __t.ok(coKey==='pion_isole'&&coRole==='a','cours ouvert sur la structure prioritaire : '+coKey+':'+coRole);
    __t.ok(document.querySelector('#coTable tr[data-k="carlsbad"][data-r="c"]'),'deuxième structure dans le tableau');
    const exs=document.querySelectorAll('#coExList [data-ex]');__t.ok(exs.length===2&&exs[0].classList.contains('active'),'exemples du plan chez les maîtres');
    const arrow=()=>document.querySelector('#coBoard svg.arrow line');__t.ok(arrow()&&/exemple\\.invalid\\/maitre\\/1/.test($('coBoardNote').innerHTML),'premier exemple sur l\\'échiquier, avec la flèche et le lien');
    const x1=arrow().getAttribute('x1');exs[1].click();
    __t.ok(exs[1].classList.contains('active')&&arrow().getAttribute('x1')!==x1&&/C – D/.test(__t.text('coBoardNote')),'second exemple affiché : '+__t.text('coBoardNote'));
    __t.ok(/youtube\\.com\\/watch\\?v=abcdefghijk&amp;t=95s/.test($('coVideos').innerHTML),'vidéo au bon moment : '+$('coVideos').innerHTML.slice(0,120));
    document.querySelector('#coTable tr[data-k="carlsbad"]').click();
    __t.ok(coKey==='carlsbad'&&document.querySelector('#coBoard .sq').dataset.sq==='h1','tu joues contre : échiquier retourné');
    showCours('pion_isole:a');__t.ok(!$('coTrain').hidden,'erreurs à rejouer');$('coTrain').click();
    __t.ok($('tDeck').value==='st_pion_isole'&&cur?.m.st==='pion_isole:a','thème « Structure » dans Trouver le coup');
    setMode('cours');document.querySelector('#coGames [data-dv]').click();
    await __t.wait(()=>dCur?.p.st==='pion_isole',3000,'partie de maître');
    __t.ok(dCur.ply>=21&&dCur.G.turn()==='b','départ à l\\'entrée dans la structure, du côté du gagnant');
    return COURS[coKey].nom`],
  ['écris ta variante : notation, consignes, puis chaque cause d\'erreur (faux moteur)', false, FAUX_MOTEUR + `
    try{showTab('entrainement');setMode('variante');__t.ok(vaCur&&!$('modeVariante').hidden&&!$('vaBlock').hidden,'mode ouvert');
     const san=(t,f)=>vaRead(t,f||new Chess().fen(),vaNotation(t)||VA_FR);
     __t.ok(san('1.e4 e5 2.Cf3 Cc6 3.Fc4').moves.map(x=>x.san).join(' ')==='e4 e5 Nf3 Nc6 Bc4','notation française');
     __t.ok(san('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O').moves.length===7,'notation anglaise, roque');__t.ok(san('e2e4 e7e5 g1f3 cc6').moves.length===4,'cases, pièce en minuscule');
     __t.ok(san('e4 d5 ed5 Dxd5').moves.map(x=>x.san).join(' ')==='e4 d5 exd5 Qxd5','prises sans x : '+san('e4 d5 ed5 Dxd5').moves.map(x=>x.san));
     __t.ok(san('d4 d5 Cf3 Cf6 Cd2').err,'coup ambigu');__t.ok(/c1, f1/.test(san('e4 e5 Fh4').bad.why),'pourquoi impossible : '+san('e4 e5 Fh4').bad.why);
     __t.ok(vaBranch('5.d3',m.fen,Array(5))===1&&vaBranch('5...h6',m.fen,Array(5))===2&&vaBranch('9.d3',m.fen,Array(5))===null,'variante secondaire : coup de départ');
     // consignes : rien n'est compté tant que la variante n'est pas complète
     __t.ok(!await ecrit(m,'d5',suite,'',2)&&/deux coups candidats/.test(__t.text('vaFeedback')),'deux candidats');
     __t.ok(!await ecrit(m,'d5 Fc5','d5 exd5 Ca5','',2)&&/Va plus loin/.test(__t.text('vaFeedback')),'au moins 3 coups');
     __t.ok(!await ecrit(m,'d5 Fc5',suite,'',null)&&/évaluation/.test(__t.text('vaFeedback')),'évaluation demandée');
     __t.ok(!srs[vaId(m)],'rien enregistré');
     cas[apres(m.fen)]={u:'d7d5'};
     __t.ok(await ecrit(m,'d5 Fc5',suite,'',2)==='ok','variante juste : '+vaCur.cause+' '+__t.text('vaFeedback'));
     __t.ok(srs[vaId(m)].h[0][1]==='ok'&&srs[vaId(m)].h[0][2]===5&&weekAct(weekKey(Date.now())).variante===1,'enregistrée et comptée dans la semaine');
     $('vaFwd').click();__t.ok(document.querySelector('#vaBoard .sq.last'),'variante à rejouer');
     __t.ok(await ecrit(m,'d5 Fc5',suite,'',4)==='eval','évaluation à côté');
     __t.ok(await ecrit(m,'d5 Fc5','d5 exd5 Ca5 Fb5+ Fd3','',2)==='vision'&&/impossible/.test(__t.text('vaOut')),'coup impossible');
     cas[apres(m.fen,'d5')]={score:500,u:'d2d3'};
     __t.ok(await ecrit(m,'d5 Fc5',suite,'',2)==='defense'&&/d3/.test(__t.text('vaFeedback')),'défense oubliée : '+__t.text('vaFeedback'));
     const n=vaCur.lines.length;__t.ok(n>1,'suite à voir');document.querySelector('#vaOut [data-va="1"]').click();__t.ok(vaCur.play===vaCur.lines[1]&&vaCur.view===1,'réfutation sur l\\'échiquier');
     __t.ok(!vaCause(vaCur,{...vaCur.res,alts:[{from:1,rows:[{loss:0}]}]}).j,'défense vue dans une variante secondaire : pas un oubli');
     for(const k in cas)delete cas[k];cas[apres(m.fen)]={score:500,u:'d7d5'};
     __t.ok(await ecrit(m,'Fc5 h6','Fc5 Cxf7 De7 Cxh8 d5','',2)==='candidat','candidat oublié');__t.ok(/Bons coups non vus : d5/.test(__t.text('vaOut')),'coup non vu listé');
     __t.ok(await ecrit(m,'Fc5 d5','Fc5 Cxf7 De7 Cxh8 d5','',2)==='choix','bon coup écarté');
     for(const k in cas)delete cas[k];cas[apres(m.fen,'d5','exd5','Na5','Bb5+','c6')]={score:200,u:'d5c6',pv:['d5c6','a7a6']};
     __t.ok(await ecrit(m,'d5 Fc5',suite,'5.d3 h6',2)==='arret','calcul arrêté trop tôt : '+vaCur.cause);
     __t.ok(/Variante secondaire/.test(__t.text('vaOut'))&&!$('vaCausesBox').hidden,'variante secondaire jugée, bilan des causes');
     document.querySelector('#vaCauses [data-train="vision"]').click();__t.ok(!$('modeVisu').hidden,'lien vers la visualisation');
     vaNext();setMode('variante');$('vaLine').dispatchEvent(new Event('focus'));document.querySelector('#vaKeys [data-key="C"]').click();document.querySelector('#vaKeys [data-key="f"]').click();
     __t.ok($('vaLine').value==='Cf','clavier d\\'échecs');
    }finally{Engine.move=vrai}
    vaNext();return $('vaStats').textContent`],
  ['écris ta variante : avec le vrai Stockfish', true, `
    setMode('variante');vaQueue=[D.moments[1]];vaNext();$('vaCand').value='d5 Fc5';$('vaLine').value='d5 exd5 Ca5 Fb5+ c6';$('vaAlt').value='4...Fc5 5.Fxf7+ Re7';
    document.querySelector('#vaEval [data-ev="2"]').click();$('vaGo').click();
    await __t.wait(()=>vaCur.done,120000,'correction : '+__t.text('vaFeedback'));
    __t.ok(vaCur.res.rows.length===5&&!vaCur.res.rows.some(x=>x.loss>=T.err),'suite théorique sans erreur : '+vaCur.res.rows.map(x=>x.san+' '+Math.round(x.loss)));
    __t.ok(vaCur.res.alts[0].from===0,'variante secondaire depuis le départ');
    $('vaWhy').click();await __t.wait(()=>document.querySelector('#vaOut [data-line]'),60000,'explication');document.querySelector('#vaOut [data-line]').click();
    __t.ok(vaCur.view===1,'variante de Stockfish à rejouer');return __t.text('vaFeedback')`],
  ['partie à l\'aveugle : coups, aides, bilan, reprise', false, `
    const vrai=Engine.move;Engine.move=async fen=>{const L=new Chess(fen).moves({verbose:true}),x=L.find(m=>m.san==='e5')||L.find(m=>!m.captured)||L[0],u=x.from+x.to;return {from:x.from,to:x.to,promotion:x.promotion,score:0,mate:null,pv:[u],lines:[{u,score:0}]}};
    const joue=t=>{$('paIn').value=t;$('paGo').click()},pcs=()=>document.querySelectorAll('#paBoard .pc').length,tour=n=>__t.wait(()=>paReady()&&paCur.G.history().length===n,3000,'mon tour après '+n);
    try{delete srs.sansvoir;setMode('sansvoir');$('paSrc').value='debut';$('paColor').value='w';$('paAide').value='vide';$('paBegin').click();
     await tour(0);__t.ok(pcs()===0,'échiquier vide');joue('e4');await tour(2);__t.ok(/1\\.\\.\\.e5/.test(__t.text('paLast')),'coup annoncé : '+__t.text('paLast'));__t.ok(!/coup selon|correct/.test(__t.text('paFeedback')),'pas de jugement pendant la partie');
     joue('Cf3');await tour(4);__t.ok(paCur.G.get('f3').type==='n','notation française');
     joue('Cf3');__t.ok(paCur.bad===1&&!/Raison/.test(__t.text('paFeedback')),'premier coup impossible');__t.move('paBoard','a4','a5');__t.ok(paCur.bad===2&&/la case a4 est vide/.test(__t.text('paFeedback')),'raison au deuxième : '+__t.text('paFeedback'));
     joue('d4 d5');__t.ok(paCur.bad===2&&paCur.G.history().length===4,'un seul coup à la fois');
     $('paPeek').click();__t.ok(pcs()===32-(32-boardOf(paCur.G).filter(Boolean).length)&&paCur.peeks===1,'coup d\\'œil');__t.move('paBoard','d2','d4');__t.ok(paCur.G.history().length===4,'pas de coup pendant le coup d\\'œil');$('paPeek').click();__t.ok(pcs()===0,'caché');
     __t.move('paBoard','f1','c4');await tour(6);
     $('paUndo').click();await tour(4);__t.ok(paCur.G.get('f1')?.type==='b'&&paCur.backs===1&&!paCur.log[5]&&/repris Bc4/.test(__t.text('paFeedback')),'coup repris : '+__t.text('paFeedback'));
     joue('Fb5');__t.ok(paCur.busy,'Stockfish réfléchit');$('paUndo').click();await tour(4);await new Promise(r=>setTimeout(r,200));__t.ok(paCur.G.history().length===4&&paCur.backs===2,'repris pendant sa réflexion : elle est annulée');
     joue('Fc4');await tour(6);
     $('paStop').click();__t.ok(pcs()>25&&/3 coups joués/.test(__t.text('paFeedback'))&&/2 coups impossibles/.test(__t.text('paFeedback'))&&/tenu 2 coups/.test(__t.text('paFeedback'))&&/2 coups repris/.test(__t.text('paFeedback'))&&/3 coups jugés/.test(__t.text('paFeedback')),'bilan : '+__t.text('paFeedback'));
     __t.ok(paRec().h.length===1&&!paRec().cur,'historique');$('paBack').click();$('paBack').click();$('paAgain').click();
     __t.ok(paCur.memo&&pcs()>25&&paCur.G.fen().split(' ')[1]==='w','position à mémoriser');$('paHideBtn').click();await tour(0);__t.ok(pcs()===0&&$('paUndo').disabled,'cachée, rien à reprendre');joue('d3');await tour(2);
     paSetup();__t.ok(!$('paResume').hidden,'reprise proposée');$('paResume').click();await tour(2);__t.ok(paCur.G.get('d3')?.type==='p','partie reprise');$('paStop').click();
     // mat, camp noir, aides, positions collées
     $('paNew').click();$('paSrc').value='fen';$('paColor').value='w';$('paAide').value='pions';paForm();$('paFen').value='8/8 w';$('paBegin').click();__t.ok(__t.text('paMsg')&&!paCur,'FEN refusé');
     $('paFen').value='6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';$('paBegin').click();$('paHideBtn').click();await tour(0);__t.ok(pcs()===3,'pions seulement');joue('Ta8#');await __t.wait(()=>paCur.over,3000,'mat');__t.ok(/tu as gagné/.test(__t.text('paFeedback'))&&$('paAgain').hidden,'mat : '+__t.text('paFeedback'));
     $('paNew').click();$('paFen').value='1. e4 e5 2. Cf3 Cc6 3. Fb5';$('paColor').value='b';$('paAide').value='jetons';$('paBegin').click();$('paHideBtn').click();await tour(0);
     __t.ok(pcs()===32&&new Set([...document.querySelectorAll('#paBoard .pc')].map(x=>x.textContent)).size===1,'jetons');__t.ok(document.querySelector('#paBoard .sq').dataset.sq==='h1','échiquier retourné');$('paStop').click();
     for(const s of ['moi','fort']){$('paNew').click();$('paSrc').value=s;$('paBegin').click();__t.ok(paCur?.memo&&paCur.G.turn()===paCur.color,'départ '+s);$('paStop').click()}
     $('paNew').click();$('paSrc').value='debut';$('paColor').value='b';paForm();$('paBegin').click();await tour(1);
     // depuis « Trouver le coup »
     setMode('coup');cur=null;buildQueue(true);__t.ok($('tBlind').hidden,'caché avant la réponse');$('tSolve').click();const f=cur.game.fen();$('tBlind').click();__t.ok(!$('modeSansvoir').hidden&&paCur.memo&&paCur.fen===f,'position reprise');$('paHideBtn').click();await tour(1);
     return paRec().h.length+' parties'}finally{Engine.move=vrai}`],
  ['partie à l\'aveugle : avec le vrai Stockfish', true, `
    setMode('sansvoir');$('paAide').value='jetons';paNew(new Chess().fen(),'w','debut');for(const [i,t] of ['e4','g4'].entries()){$('paIn').value=t;$('paGo').click();await __t.wait(()=>paReady()&&paCur.G.history().length===2*i+2,90000,'réponse : '+__t.text('paFeedback'))}
    const last=__t.text('paLast');$('paStop').click();__t.ok(/2 coups jugés/.test(__t.text('paFeedback')),'bilan : '+__t.text('paFeedback'));return last+' · '+__t.text('paFeedback')`],
  ['visualisation : les quatre exercices, difficulté qui s\'adapte', false, `
    setMode('visu');const go=(ex,d)=>{const r=viRec();r.ex=ex;r.d[ex]=d;viSelects();viNext()},bon=()=>viAnswer(viCur.ask.v);
    __t.ok(viDark('a1')&&!viDark('h1')&&viDark('f6'),'couleur des cases');__t.ok(viKnight('b1','f7').length===5||viKnight('b1','f7').length-1===4,'trajet du cavalier : '+viKnight('b1','f7'));
    go('suivi',0);__t.ok(!$('viNav').offsetParent,'◀/▶ cachés avant la réponse');viAnswer(viCur.ask.v);__t.ok($('viNav').offsetParent,'◀/▶ après la réponse');viRec().h=[];
    go('ech',0);__t.ok(!document.querySelector('#viBoard .sq'),'échiquier caché');
    for(let i=0;i<3;i++){go('ech',viDiff('ech'));bon()}
    __t.ok(viDiff('ech')===1&&/Plus difficile/.test(__t.text('viFeedback')),'3 réussites : plus difficile');__t.ok(document.querySelectorAll('#viBoard .sq').length===64,'échiquier montré après la réponse');
    for(let i=0;i<2;i++){viNext();viAnswer('faux')}__t.ok(viDiff('ech')===0,'2 échecs : plus facile');
    for(let i=0;i<60;i++){viBoardAsk(2)}
    go('mem',0);__t.ok(viCur.phase==='voir'&&document.querySelectorAll('#viBoard .pc').length===4,'4 pièces montrées');
    $('viHide').click();__t.ok(!document.querySelector('#viBoard .pc')&&!$('viCheck').hidden,'pièces cachées');
    for(const [s,k] of Object.entries(viCur.goal)){document.querySelector('#viAns [data-tool="'+k+'"]').click();__t.sq('viBoard',s)}
    $('viCheck').click();__t.ok($('viFeedback').classList.contains('ok'),'position reconstruite');
    viNext();$('viHide').click();$('viCheck').click();__t.ok($('viFeedback').classList.contains('ko')&&/Cases à revoir/.test(__t.text('viFeedback')),'position vide : à revoir');
    for(let d=0;d<VI_MEM.length;d++){go('mem',d);__t.ok(!viCur.none&&Object.keys(viCur.goal).length<=VI_MEM[d],'mémoire '+d)}
    const vu=new Set();
    for(const [ex,n] of [['suivi',VI_SUIVI.length],['efface',VI_FADE.length]])for(let d=0;d<n;d++)for(let i=0;i<4;i++){go(ex,d);const c=viCur;__t.ok(!c.none&&c.ask,ex+' '+d);
     if(ex==='efface'&&c.fade!=='coups'){__t.ok(c.phase==='voir'&&$('viLine').hidden,'position montrée d\\'abord');$('viHide').click()}
     __t.ok(!/[+#]/.test(__t.text('viLine')),'échecs non indiqués');vu.add(c.ask.click?'ou':c.ask.opts.length);
     if(c.fade==='vide')__t.ok(!document.querySelector('#viBoard .pc'),'échiquier vide');if(c.fade==='coups')__t.ok(c.start.startsWith('rnbqkbnr/pppppppp'),'depuis le début');
     if(c.ask.click)__t.sq('viBoard',c.ask.v);else document.querySelector('#viAns [data-v="'+c.ask.v+'"]').click();
     __t.ok(c.phase==='fini'&&$('viFeedback').classList.contains('ok'),'réponse juste');$('viBack').click();__t.ok(c.view===c.line.length-1,'suite à parcourir')}
    go('suivi',1);return 'questions vues : '+[...vu].join(', ')`],
  ['juger la position : cinq exercices, conseil d\'après les causes, biais d\'évaluation', false, `
    setMode('juger');const go=ex=>{jgRec().ex=ex;jgNext();return jgCur};
    let c=go('forces');for(let i=0;i<20;i++){const x=go('forces');__t.ok(!x.none&&Object.keys(x.list).length>=2&&Object.values(x.list).every(s=>/[x+#]/.test(s)),'échecs et prises : '+JSON.stringify(x.list))}
    c=jgCur;for(const u of Object.keys(c.list))__t.move('jgBoard',u.slice(0,2),u.slice(2,4));$('jgCheck').click();
    __t.ok(c.done&&$('jgFeedback').classList.contains('ok'),'tout trouvé : '+__t.text('jgFeedback'));
    go('forces');$('jgCheck').click();__t.ok(/Oubliés/.test(__t.text('jgFeedback'))&&document.querySelector('#jgBoard .sq.zone'),'oublis montrés');
    const vus=new Set();for(let i=0;i<30;i++){c=go('calme');vus.add(c.v);document.querySelector('#jgAns [data-v="'+c.v+'"]').click();__t.ok(c.done&&$('jgFeedback').classList.contains('ok'),'bonne réponse')}
    __t.ok(vus.size===2,'positions calmes et tendues : '+[...vus]);
    for(let i=0;i<40;i++)__t.ok(!go('compare').none,'toujours une comparaison');c=jgCur;__t.ok(document.querySelectorAll('#jgDuo .board .sq').length===128,'deux échiquiers');const faux=c.v==='A'?'B':'A';document.querySelector('#jgAns [data-v="'+faux+'"]').click();
    __t.ok($('jgFeedback').classList.contains('ko')&&!$('jgWhy').hidden,'mauvaise réponse expliquée');
    // échange : dames échangées à perte dans une partie, échange conseillé dans une autre position
    const P='3qk3/8/8/8/8/8/3Q4/3K4 w - - 0 1';__t.ok(jgTrade(P,'Qxd8+')&&!jgTrade('3qk3/8/8/8/8/8/3Q4/3K4 w - - 0 1','Qd4'),'échange reconnu');
    __t.ok(!jgTrade('3q4/7k/8/8/8/8/3Q4/3K4 w - - 0 1','Qxd8'),'dame gratuite : pas un échange');
    for(const ex of ['echange','finale']){c=go(ex);__t.ok(c.none||c.opts.length>=2,ex)}
    // cause la plus fréquente → exercice conseillé
    const H=(k,n)=>Array.from({length:n},(_,i)=>[Date.now()+i,k,2,5,null]);srs['va:test']={t:1,h:H('arret',30)};go('forces');
    __t.ok(vaTopCause()==='arret'&&jgMain()==='calme'&&/Calcul arrêté trop tôt/.test(__t.text('jgAdvice')),'conseil : '+__t.text('jgAdvice'));
    $('jgGo').click();__t.ok(jgCur.ex==='calme','le conseil ouvre l\\'exercice');__t.ok(buildPlan(weekKey(Date.now())).goals.some(g=>g.k==='juger'),'objectif de la semaine adapté');delete srs['va:test'];
    // biais
    __t.ok(evalSkew(4,2,'w')===2&&evalSkew(4,2,'b')===-2,'sens de l\\'écart');const old=Object.keys(srs).filter(k=>/^(et|va):/.test(k)).map(k=>[k,srs[k]]);old.forEach(([k])=>delete srs[k]);
    renderBias();__t.ok(/Encore 10/.test(__t.text('eBias')),'pas assez de réponses');
    srs['et:test']={t:1,h:Array.from({length:30},(_,i)=>[i,{ev:50},{d:i%2?2:i%4?1:0,k:i%2?['moi_paire_fous']:['adv_isoles']}])};renderBias();
    __t.ok(/trop optimiste :/.test(__t.text('eBias'))&&/tu surestimes ton camp/.test(__t.text('eBias')),'biais optimiste, plus net avec la paire de fous : '+__t.text('eBias'));
    srs['et:test'].h.forEach((h,i)=>h[2].d=i%2?1:-1);renderBias();__t.ok(/Pas de biais net/.test(__t.text('eBias')),'pas de biais');
    delete srs['et:test'];old.forEach(([k,v])=>srs[k]=v);renderBias();return __t.text('jgTitle')`],
  ['ma semaine : objectifs, progression, temps choisi, objectif perso, adaptation et « Y aller »', false, `
    showTab('accueil');const mk=weekKey(Date.now()),plan=srs['sem:'+mk];
    __t.ok(plan&&document.querySelectorAll('#semGoals .goal').length===4,'4 objectifs avec 2 h : '+document.querySelectorAll('#semGoals .goal').length);
    const th=plan.goals.find(g=>g.k==='theme');__t.ok(th&&plan.goals.some(g=>['gaffes','temps','tilt','lentes'].includes(g.k)),'un objectif de thème et un objectif de jeu');
    const s0=goalStatus(th,mk);logAct('coup',{deck:th.deck,ok:true});__t.ok(goalStatus(th,mk).val===s0.val+1,'une position rejouée compte');
    $('semBudget').value='4';$('semBudget').dispatchEvent(new Event('change'));
    __t.ok(document.querySelectorAll('#semGoals .goal').length===6&&goalStatus(th,mk).target===2*s0.target,'4 h : deux objectifs de plus, deux fois plus de positions');
    $('semPerso').value='2 parties en club';$('semPerso').dispatchEvent(new Event('change'));__t.ok(!$('semPersoOk').disabled,'objectif perso écrit');
    $('semPersoOk').checked=true;$('semPersoOk').dispatchEvent(new Event('change'));__t.ok(srs['sem:'+mk].perso.ok,'objectif perso coché');
    // semaine précédente avec le thème atteint : il devient plus exigeant (+20 %)
    const pk=dayKey(addDays(parseDay(mk),-7));srs['sem:'+pk]={t:1,h:2,goals:[{k:'theme',deck:th.deck,lvl:1}],perso:{txt:'',ok:false}};
    srs['j:'+pk+':test']={t:1,c:{coup:99,d:{[th.deck]:99}}};
    __t.ok(buildPlan(mk).goals[0].lvl===1.2,'objectif atteint la semaine précédente : +20 %');
    renderSemaine();__t.ok(/1\\/1/.test(__t.text('semHist')),'bilan de la semaine précédente : '+__t.text('semHist'));
    document.querySelector('#semGoals [data-go="'+plan.goals.indexOf(th)+'"]').click();
    __t.ok(!$('modeCoup').hidden&&$('tDeck').value===th.deck,'« Y aller » ouvre le thème dans Trouver le coup');
    return goalLabel(th,4).replace(/<[^>]+>/g,'')`],
  ['navigation : 5 onglets, anciens liens, filtres, sommaire, réglages, repères de l\'accueil', false, `
    const shown=t=>!document.querySelector('.tab[data-tab="'+t+'"]').hidden;
    __t.ok(document.querySelectorAll('#tabs a').length===5,'5 onglets');
    showTab('analyse');__t.ok(shown('diagnostic')&&$('globalFilters').offsetParent,'ancien lien #analyse : diagnostic, avec les filtres');
    document.querySelector('#diagToc [data-sec="secComportement"]').click();__t.ok($('secComportement').offsetParent,'sommaire du diagnostic');
    showTab('historique');__t.ok(shown('parties')&&$('globalFilters').offsetParent,'ancien lien #historique : parties, avec les filtres');
    showTab('entrainement');__t.ok(!$('globalFilters').offsetParent,'pas de filtres à l\\'entraînement');
    setMode('otb');__t.ok(!$('modeOtb').hidden&&$('modeDesc').textContent.length>10,'« Mes parties sur l\\'échiquier » : un mode à part, décrit');
    document.querySelector('.gear').click();await __t.wait(()=>shown('reglages'),3000,'réglages');
    __t.ok($('langue').offsetParent&&$('syncBtn').offsetParent,'langue et synchronisation dans les réglages');
    showTab('accueil');const tiles=document.querySelectorAll('#homeStats .tile');__t.ok(tiles.length>=2,'repères de l\\'accueil : '+tiles.length);
    __t.ok(document.querySelectorAll('#profForts li,#profFaibles li').length>=2&&$('profSub').textContent.length>10,'aperçu du profil : points forts et à améliorer');
    const hp=document.querySelectorAll('#homePrio .hprio');__t.ok(hp.length>=1&&hp.length<=3,'priorités sur l\\'accueil : '+hp.length);
    hp[0].querySelector('[data-deck]').click();__t.ok(!$('modeCoup').hidden&&shown('entrainement')&&$('tDeck').value===hp[0].querySelector('[data-deck]').dataset.deck,'« S\\'entraîner » ouvre le thème de la priorité');
    showTab('accueil');tiles[0].click();__t.ok(shown('diagnostic'),'un repère mène au diagnostic');
    return tiles.length+' repères'`],
  ['séance guidée : étapes tirées de « Ma semaine », compte, étape suivante, bilan', false, `
    showTab('accueil');$('semStart').click();
    __t.ok(seance&&!$('seance').hidden&&!document.querySelector('.tab[data-tab="entrainement"]').hidden,'séance ouverte dans l\\'entraînement');
    const st=seance.steps[0];__t.ok(['theme','libre'].includes(st.k)&&st.n>0,'première étape : positions du thème');
    __t.ok(!$('seance').classList.contains('done'),'étape en cours');
    for(let i=0;i<st.n;i++)logAct('coup',{deck:st.g.deck,ok:true});
    __t.ok($('seance').classList.contains('done'),'étape comptée et terminée');
    let n=0;while(!seance.fin&&n++<10)document.querySelector('#seance [data-se="next"]').click();
    __t.ok(seance.fin&&seance.steps[0].done===st.n,'bilan de la séance');
    document.querySelector('#seance [data-se="stop"]').click();__t.ok($('seance').hidden&&seance===null,'bandeau fermé');
    return seance===null?st.n+' positions, '+n+' étapes ensuite':''`],
  ['finales : conseil, puis meilleur coup de Stockfish', true, `
    setMode('finales');await __t.wait(()=>fCur,3000,'finale');__t.ok($('fHint').textContent==='Conseil','bouton Conseil');
    $('fHint').click();__t.ok(!$('fConseil').hidden&&$('fHint').textContent==='Meilleur coup','conseil affiché');
    $('fHint').click();await __t.wait(()=>document.querySelector('#fBoard svg.arrow'),60000,'flèche de Stockfish');
    __t.ok(fCur.help,'aide notée');
    const c=fCur,a=c.eh;__t.move('fBoard',a.from,a.to);await __t.wait(()=>c.judge&&!c.busy,60000,'coup jugé');
    __t.ok(['best','bon','ok','mat'].includes(c.judge.v)&&__t.text('fFeedback').includes(c.judge.san),'coup de Stockfish jugé bon : '+__t.text('fFeedback'));
    __t.ok(!/◀/.test(__t.text('fFeedback')),'pas de ◀ dans les finales');
    return __t.text('fFeedback')`],
  ['adversaire : tes ouvertures face aux siennes', false, FAUX_ADVERSAIRE + `
    const row=(col,re)=>[...document.querySelectorAll('#oppMatch tr[data-sig]')].find(r=>r.cells[0].textContent===col&&re.test(r.cells[1].textContent));
    const it=row('Blancs',/Italian/),si=row('Blancs',/Sicilian/),qg=row('Noirs',/Queens Gambit/);
    __t.ok(it&&it.dataset.sig==='1','Italienne à viser : '+(it&&it.textContent));__t.ok(/1\\.e4 e5 2\\.Nf3 Nc6 3\\.Bc4/.test(it.textContent),'ligne commune : '+it.textContent);
    __t.ok(/viser/.test(it.cells[2].textContent)&&/50/.test(it.cells[4].textContent)&&/\\(6\\)/.test(it.cells[4].textContent)&&/^0/.test(it.cells[5].textContent),'scores : '+it.textContent);
    __t.ok(si&&si.dataset.sig==='null','Sicilienne à préparer (jamais jouée)');__t.ok(qg&&qg.dataset.sig==='null','ses Blancs face à tes Noirs');
    __t.ok(familyKey("Queen's Gambit Declined: Exchange")===familyKey('Queens Gambit Declined'),'même ouverture sur les deux sites');
    // écart faible : pas de conseil ; mauvais score du joueur là où l'adversaire gagne : à éviter
    const g=(n,p)=>Array.from({length:n},()=>({white:false,pts:p,opening:'Italian Game',moves:['e4']})),o=(n,p)=>g(n,p).map(x=>({...x,opening:'French Defense'}));
    const me=(n,p,f)=>Array.from({length:n},()=>({couleur:'Blancs',pts:p,famille:f}));
    const sig=(h,m)=>matchups(h,m).find(r=>r.name==='Italian Game').sig;
    __t.ok(sig([...g(20,1),...o(20,0)],[...me(20,0,'Italian Game'),...me(20,1,'French Defense')])===-1,'à éviter');
    __t.ok(sig([...g(10,.5),...o(10,.5)],[...me(10,.5,'Italian Game'),...me(10,.5,'French Defense')])===0,'pas d\\'écart');
    return it.textContent`],
  ['adversaire : s\'entraîner contre ses ouvertures', false, `
    // sans moteur : preEval et engineReply remplacés (évaluation nulle, coup imposé)
    const pre0=preEval,rep0=engineReply;preEval=async()=>({score:0,from:'a2',to:'a3'});engineReply=async()=>({from:'a7',to:'a6',after:300});
    try{const btn=re=>[...document.querySelectorAll('#oppMatch tr[data-sig]')].find(r=>re.test(r.cells[1].textContent)).querySelector('[data-ct]');
     const mine=n=>__t.wait(()=>!ct.busy&&ct.G.history().length===n,3000,'à toi après '+n+' coups : '+ct.G.history());
     btn(/French/).click();__t.ok(ct.me==='w'&&/French/.test(__t.text('ctTitle')),'Française, toi avec les Blancs');
     __t.move('ctBoard','e2','e4');await mine(2);__t.ok(ct.G.history()[1]==='e6','sa Française : '+ct.G.history());
     __t.ok(/6 de ses 6/.test(__t.text('ctInfo')),'fréquence : '+__t.text('ctInfo'));
     __t.move('ctBoard','b2','b3');await mine(4);__t.ok(ct.G.history()[3]==='a6'&&/absente/.test(__t.text('ctInfo'))&&/1600/.test(__t.text('ctInfo')),'hors de ses parties : Stockfish à son niveau : '+__t.text('ctInfo'));
     await __t.wait(()=>ct.judge?.bad&&/b3/.test(__t.text('ctFb')),3000,'coup jugé');
     $('ctBack').click();__t.ok(ct.G.history().join(' ')==='e4 e6','◀ reprend ton coup et sa réponse');
     __t.move('ctBoard','d2','d4');await mine(4);__t.ok(ct.G.history()[3]==='d5','retour dans ses parties');
     $('ctStop').click();__t.ok(document.querySelector('#ctFb .recap')&&!/b3/.test(document.querySelector('#ctFb .recap').textContent),'bilan sans le coup repris');
     $('ctBack').click();$('ctBack').click();__t.ok(ct.G.history().length===0&&$('ctBack').disabled&&!ct.over,'retour au départ');
     btn(/Queens/).click();await mine(1);__t.ok(ct.me==='b'&&ct.G.history()[0]==='d4','avec les Noirs, il commence');
     $('ctAgain').click();$('ctBack').disabled||$('ctBack').click();await mine(1);
     document.querySelector('#ctPanel [data-ct="Blancs"]').click();__t.ok(ct.me==='w'&&ct.row===null,'toutes ses ouvertures');
     // interversion : même position par un autre ordre de coups ; tirage : fréquence, puis variété
     const T=new Chess();['Nf3','d5','d4'].forEach(s=>T.move(s));const g1={white:false,moves:['d4','d5','Nf3','Nf6']},g2={white:false,moves:['d4','d5','Nf3','e6']},B=await opponentBook([g1,g2]);
     __t.ok(bookAt(B,ctKey(T)).e6===1&&bookAt(B,ctKey(T)).Nf6===1,'interversion');__t.ok(!bookAt(B,ctKey(T),new Set([g1])).e6,'ouverture choisie d\\'abord');
     __t.ok(bookAt(B,ctKey(T),new Set()).e6===1&&bookAt(B,'inconnue')===null,'sinon toutes ses parties');
     const seen={};__t.ok(bookMove({c5:3,e5:1},seen,'k',()=>.7).san==='c5'&&bookMove({c5:3,e5:1},seen,'k',()=>.7).san==='e5','un coup déjà vu sort moins souvent');
    }finally{preEval=pre0;engineReply=rep0}
    return __t.text('ctTitle')`],
  ['adversaire : entraînement avec le vrai Stockfish', true, `
    document.querySelector('#ctPanel [data-ct="Blancs"]').click();__t.move('ctBoard','g2','g4');
    await __t.wait(()=>!ct.busy&&ct.G.history().length===2&&ct.judge,120000,'réponse et jugement : '+__t.text('ctFb'));
    __t.ok(ct.judge.bad,'1.g4 jugé : '+__t.text('ctFb'));
    $('ctHint').click();await __t.wait(()=>document.querySelector('#ctBoard svg.arrow'),60000,'flèche');
    return __t.text('ctFb')`],
];

// LANGUE=en : la page est en anglais ; on parcourt chaque onglet et chaque mode d'entraînement à la recherche de texte
// resté en français (mots courants qui n'existent pas en anglais). Les données synthétiques n'ont aucun mot français.
const SCENARIOS_EN = [
  ['en anglais : aucun texte français visible', false, `
    const FR=/(?<![\\p{L}\\p{N}])(parties?|coups?|victoires?|défaites?|nulles?|ouvertures?|milieu|finales?|gaffes?|erreurs?|imprécisions?|entraînement|échiquier|pièces?|pions?|tours?|dames?|fous?|cavaliers?|tu|ton|ta|tes|toi|les|des|du|une|avec|pour|dans|sur|est|sont|joueurs?|adversaires?|blancs|noirs|depuis|mois|semaines?|aucune?|trouver|jouer|meilleur|séries?|niveau)(?![\\p{L}\\p{N}])/iu;
    const found=window.__fr=new Set();
    const look=window.__look=where=>{for(const line of document.body.innerText.split('\\n')){const m=line.match(FR);if(m)found.add(where+' ['+m[1]+'] '+line.trim().slice(0,100))}};
    __t.ok(document.documentElement.lang==='en'&&LANG==='en','page en anglais');
    const tabs=[...document.querySelectorAll('.tab')].map(t=>t.dataset.tab);
    for(const t of tabs){showTab(t);await new Promise(r=>setTimeout(r,80));look('onglet '+t)}
    showTab('entrainement');
    for(const m of MODES){setMode(m);await new Promise(r=>setTimeout(r,200));look('mode '+m)}
    __t.ok(!found.size,found.size+' lignes restées en français : '+[...found].slice(0,60).join(' ¦ '));
    return tabs.length+' onglets, '+MODES.length+' modes'`],
  ['en anglais : préparation d\'un adversaire', false, `
    const found=__fr;found.clear();` + FAUX_ADVERSAIRE + `__look('adversaire');
    const pre0=preEval,rep0=engineReply;preEval=async()=>({score:0,from:'a2',to:'a3'});engineReply=async()=>({from:'a7',to:'a6',after:300});
    try{document.querySelector('#ctPanel [data-ct="Blancs"]').click();__t.move('ctBoard','e2','e4');await __t.wait(()=>!ct.busy&&ct.G.history().length===2,3000,'sa réponse');__look('entraînement : ses coups');
     __t.move('ctBoard','a2','a4');await __t.wait(()=>!ct.busy&&ct.judge,3000,'jugement');__look('entraînement : Stockfish');$('ctStop').click();__look('entraînement : bilan')}finally{preEval=pre0;engineReply=rep0}
    __t.ok(!found.size,'lignes restées en français : '+[...found].join(' ¦ '));return 'ok'`],
  ['en anglais : messages des exercices', false, `
    const found=__fr;found.clear();const look=__look,pause=()=>new Promise(r=>setTimeout(r,150));
    showTab('entrainement');setMode('coup');await __t.wait(()=>cur,3000,'position');const c=cur,b=c.best;
    $('tHint').click();look('indice 1');$('tHint').click();look('indice 2');__t.move('board',b.from,b.to);await pause();look('coup joué');
    setMode('etude');await __t.wait(()=>eCur,3000,'étude');look('étude : évaluation');
    document.querySelector('#eBody [data-ev]').click();await pause();look('étude : après évaluation');
    if(eCur.step==='why'){document.querySelector('#eBody [data-why]').click();await pause();look('étude : origine')}
    $('eValidate').click();await pause();look('étude : énoncés validés');startMove();await pause();look('étude : ton coup');
    $('eHint').click();look('étude : indice');$('eHint').click();__t.move('eBoard',eCur.bestMv.from,eCur.bestMv.to);await pause();look('étude : coup joué');
    setMode('devine');await __t.wait(()=>dCur,3000,'devine');$('dHint').click();look('devine : indice');
    const u=dCur.moves[dCur.ply];__t.move('dBoard',u.slice(0,2),u.slice(2,4));await pause();look('devine : coup joué');
    setMode('cours');await __t.wait(()=>coKey,3000,'cours');look('cours');document.querySelector('#coTable tr[data-k="carlsbad"]').click();await pause();look('cours carlsbad');
    setMode('finales');await __t.wait(()=>fCur,3000,'finale');$('fHint').click();await pause();look('finales : conseil');
    setMode('serie');await pause();look('série');
    setMode('variante');__t.ok(/^Nxe5/.test($('vaCand').placeholder),'exemple en notation anglaise');{const vrai=Engine.move;try{Engine.move=async fen=>{const x=new Chess(fen).moves({verbose:true})[0],u=x.from+x.to;return {...x,score:0,mate:null,pv:[u],lines:[{u,score:0}]}};
     vaQueue=[D.moments[1]];vaNext();await vaCorrect();look('variante : consigne');$('vaCand').value='d5 Bc5';$('vaLine').value='d5 exd5 Na5 Bb5+ Bd3';$('vaAlt').value='5.d3 h6';vaCur.ev=2;await vaCorrect();__t.ok(vaCur.cause==='vision','cause : '+vaCur.cause);look('variante : correction')}finally{Engine.move=vrai}}
    setMode('juger');for(const ex of Object.keys(JG_EX))for(let i=0;i<6;i++){jgRec().ex=ex;jgNext();look('juger '+ex);if(jgCur.none)continue;if(ex==='forces')$('jgCheck').click();else document.querySelector('#jgAns [data-v]').click();look('juger '+ex)}
    srs['et:test']={t:1,h:Array.from({length:30},(_,i)=>[i,{ev:50},{d:i%2?2:0,k:i%2?['moi_paire_fous']:['adv_isoles']}])};renderBias();setMode('etude');look('biais');
    setMode('visu');for(const ex of Object.keys(VI_EX))for(let d=0;d<VI_EX[ex].diff.length;d++){viRec().ex=ex;viRec().d[ex]=d;viSelects();viNext();look('visu '+ex);if(viCur.phase==='voir')viHide();look('visu '+ex);if(ex==='mem')viCheck();else viAnswer('x');look('visu '+ex)}
    setMode('aveugle');await pause();look('aveugle');
    {const vrai=Engine.move;try{Engine.move=async fen=>{const x=new Chess(fen).moves({verbose:true})[0],u=x.from+x.to;return {...x,score:0,mate:null,pv:[u],lines:[{u,score:0}]}};
     const fini=()=>__t.wait(()=>paReady(),3000,'mon tour');setMode('sansvoir');for(const o of $('paSrc').options){$('paSrc').value=o.value;paForm();look('à l\\'aveugle : départ')}
     $('paFen').value='zz';$('paBegin').click();look('à l\\'aveugle : refus');$('paFen').value='1. e4 e5 2. Nf3';$('paColor').value='b';$('paBegin').click();look('à l\\'aveugle : mémoriser');$('paHideBtn').click();await fini();
     $('paMovesBox').open=true;for(const t of ['Qa1','Qa1','Nc6']){$('paIn').value=t;$('paGo').click();look('à l\\'aveugle : '+t)}await fini();look('à l\\'aveugle : tour');$('paPeek').click();look('à l\\'aveugle : coup d\\'œil');$('paPeek').click();$('paUndo').click();look('à l\\'aveugle : repris');await fini();$('paIn').value='Nc6';$('paGo').click();await fini();$('paStop').click();look('à l\\'aveugle : bilan');paSetup();look('à l\\'aveugle : historique')}finally{Engine.move=vrai}}
    __t.ok(!found.size,found.size+' lignes restées en français : '+[...found].slice(0,60).join(' ¦ '));
    return 'ok'`],
];
const RUN = process.env.LANGUE === 'en' ? SCENARIOS_EN : SCENARIOS;

const profile = mkdtempSync(join(tmpdir(), 'chess-up-'));
const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
  '--no-default-browser-check', '--disable-extensions', '--window-size=1280,1000',
  ...(process.env.CI ? ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] : []),   // runners Ubuntu : ni bac à sable, ni GPU, /dev/shm petit
  'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
let browserLog = '', browserExit = null;
proc.stderr.on('data', d => { browserLog = (browserLog + d).slice(-4000); });   // fin de la sortie d'erreur, affichée si le navigateur ne démarre pas
proc.on('exit', (code, sig) => { browserExit = sig || code; });
proc.on('error', e => { browserExit = e.code || e.message; });
let failed = 0, browser = null;
try {
  const port = await until(() => {
    if (browserExit !== null) throw new Error(`navigateur arrêté au démarrage (${browserExit}) :\n${browserLog}`);
    const f = join(profile, 'DevToolsActivePort'); return existsSync(f) && readFileSync(f, 'utf8').split('\n')[0];
  }, 30000, 'démarrage du navigateur').catch(e => { throw new Error(e.message.startsWith('attente') ? `${e.message} (${exe})\n${browserLog}` : e.message); });
  const base = `http://127.0.0.1:${port}`;
  browser = cdp((await (await fetch(base + '/json/version')).json()).webSocketDebuggerUrl);
  await browser.open;
  const target = await until(async () => (await (await fetch(base + '/json/list')).json()).find(t => t.type === 'page'), 10000, 'onglet');
  const page = cdp(target.webSocketDebuggerUrl);
  await page.open;
  const errors = [];
  let loaded = false;
  page.on(m => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Page.loadEventFired') loaded = true;
  });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  const [w, h] = (process.env.TAILLE || '1280x1000').split('x').map(Number);   // TAILLE=390x844 : téléphone
  await page.send('Emulation.setDeviceMetricsOverride', {width: w, height: h, deviceScaleFactor: 1, mobile: w < 600});
  await page.send('Page.navigate', {url: pathToFileURL(html).href});
  await until(() => loaded, 60000, 'chargement de la page');
  const run = async body => {
    const r = await page.send('Runtime.evaluate', {expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await run(HELPERS + `await __t.wait(()=>typeof Chess!=='undefined',30000,'chess.js (CDN)')`);
  for (const [name, engine, body] of RUN) {
    if (engine && !MOTEUR) { console.log(`- ${name} : sauté (SANS_MOTEUR)`); continue; }
    const t0 = Date.now();
    try { const v = await run(body); console.log(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)${v != null ? ' · ' + v : ''}`); }
    catch (e) { failed++; console.log(`✗ ${name} : ${e.message.split('\n')[0]}`); }
    const wide = await run(`const d=document.documentElement;return d.scrollWidth>d.clientWidth+1?d.scrollWidth+' px pour '+d.clientWidth:null`);
    if (wide) { failed++; console.log(`✗ ${name} : la page défile horizontalement (${wide})`); }
    if (process.env.CAPTURES) {   // capture d'écran après chaque scénario, pour vérifier le rendu à l'œil
      await page.send('Page.bringToFront');   // sans fenêtre, un onglet jamais « montré » ne produit pas d'image
      await run(`[...document.querySelectorAll('.board')].find(b=>b.offsetParent)?.scrollIntoView({block:'center'})`);
      const shot = await Promise.race([page.send('Page.captureScreenshot', {format: 'png'}), sleep(10000).then(() => null)]);
      if (!shot) { console.log('  (capture d\'écran impossible)'); continue; }
      const {data} = shot;
      writeFileSync(join(process.env.CAPTURES, `${process.env.LANGUE || 'fr'}-${RUN.findIndex(s => s[0] === name) + 1}.png`), Buffer.from(data, 'base64'));
    }
  }
  if (errors.length) { failed++; console.log('✗ exceptions dans la page :\n  ' + errors.join('\n  ')); }
} catch (e) {
  failed++; console.log('✗ ' + e.message);
} finally {
  try { if (browser) await Promise.race([browser.send('Browser.close'), sleep(3000)]); } catch (e) { /* déjà fermé */ }
  await Promise.race([new Promise(r => proc.once('exit', r)), sleep(5000)]);
  if (proc.exitCode === null) proc.kill();
  try { rmSync(profile, {recursive: true, force: true}); } catch (e) { /* fichiers encore verrouillés sous Windows */ }
}
console.log(failed ? `${failed} échec(s)` : 'tous les scénarios passent');
process.exit(failed ? 1 : 0);
