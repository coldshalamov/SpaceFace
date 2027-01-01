// Circuit selection is a real launch path, not a second campaign-save namespace.
import { el, cue, words } from '../kit/index.js';
import { injectDeckplate } from '../deckplate/index.js';
import { injectRaceBoardLayouts } from '../orrery/raceBoardLayouts.js';
import { injectOrrery } from '../orrery/tokens.js';
import { stagger, reducedMotion } from '../orrery/motion.js';
import { syncScrollExtent } from '../orrery/scrollExtent.js';
import { dressLampKey } from '../orrery/lampKey.js';
import { menuBackLabel } from '../orrery/menuPrint.js';
import { confirm } from '../confirm.js';
import { RACING_CIRCUITS, courseForLevel, practiceContractForLevel, raceContractById, raceLevelById, racingOfferFor, racingSeedFor, circuitContracts } from '../../data/raceLevels.js';
import { readRaceRecords, raceRecordKey, normalizeSteeringView, preferredSteeringView, STEERING_VIEWS, activeRaceMission } from '../../systems/racingSteer.js';
import { armRacingContract, stageRacingLaunch } from '../racingLaunch.js';
import { setSteeringView, lastRacingResult } from '../racingControls.js';
import { promptText } from '../bindings.js';
import { createRacingMap, formatRaceTime } from '../chart/chartLayers.js';
import { formatDistance } from '../units.js';
import { DEFAULT_STARTER_ID, NEW_GAME_STARTERS } from '../../data/newGameDefaults.js';
import { RACING_DRIVES } from '../../data/racingLoadouts.js';
import { isRacingCorridorSession } from '../../world/racingCorridor.js';
import { RACING_MODES, RACING_DIFFICULTIES, CUP_HEATS, currentRacingCup, restoreRacingCup,
  abandonRacingCup, stageRacingCupHeat, releaseRacingCupHeat, readRacingCareer, selectRacingLivery,
  awardCourseMedal } from '../../systems/racingCareer.js';
import { RACING_COSMETICS, racingCosmeticFor, racingCosmeticUnlocked } from '../../data/racingCosmetics.js';
import { listRacingGhosts, exportRacingGhostByKey, clearRacingGhostByKey } from '../../systems/racingGhosts.js';
import { racingStorage } from '../../save/store/racingStorage.js';
import { renderRacingRecognition } from '../racingRecognition.js';
import { racingSetPieceDefinitions } from '../../data/racingSetPieces.js';
import { pluralWord } from '../numberFormat.js';
import { SECTORS } from '../../data/sectors.js';
import { LINE_TRIALS } from '../../data/lineTrials.js';
import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';


const storageOf=()=>{try{return globalThis.localStorage||null;}catch{return null;}};
const manager=ctx=>ctx?.screenManager||ctx?.screens||ctx?.registry?.get?.('ui')?.screenManager;
const pop=ctx=>manager(ctx)?.popScreen?.();
const inFlight=ctx=>ctx?.state?.mode==='flight';

export async function runContract(ctx, contractId, level, fit, confirmLaunch = confirm) {
  if(!ctx?.bus)return false;
  const temporary=isRacingCorridorSession(ctx.state);
  // AL-RACE-2: sector circuits skip the in-sector campaign shortcut entirely —
  // they only exist inside their staged temporary session.
  if(inFlight(ctx)&&!temporary&&fit.raceMode==='time-trial'&&level.temporaryOnly!==true
    &&ctx.state.world?.currentSectorId===level.sectorId){
    // The arm can resolve on a worker rpc ack — a promise is not an acceptance result.
    const result=await armRacingContract(ctx,contractId,{...fit,allowEnterSector:false});
    if(result?.ok&&!result.reused){pop(ctx);return true;}
    return false;
  }
  const live=inFlight(ctx);
  const ok=temporary||ctx?.state?.mode==='menu'||await confirmLaunch({
    title:live?'Leave this flight for a circuit?':'Launch a temporary circuit flight?',
    body:live
      ? 'This replaces the current in-memory flight. Save it first to keep unsaved progress. Campaign slots cannot be overwritten during the circuit, including by autosave. Local racing bests are retained.'
      : `${level.name}. Campaign save slots stay untouched, including autosave. Local racing bests are retained.`,
    confirmLabel:'Launch circuit',cancelLabel:'Back',
  });
  if(!ok)return false;
  const cupFields=fit.raceMode==='cup'?stageRacingCupHeat(contractId,fit):{};
  if(!cupFields){ctx.bus.emit('toast',{text:'Continue the current cup heat or end the cup first.',kind:'info',ttl:3});return false;}
  const staged=stageRacingLaunch(contractId,{...fit,...cupFields});
  if(!staged||staged.ok===false){
    releaseRacingCupHeat(cupFields);
    if(staged?.reason==='time_trial_only')ctx.bus.emit('toast',{text:'Select Time trial to fly this circuit.',kind:'info',ttl:4});
    return false;
  }
  const career=readRacingCareer(storageOf());
  ctx.bus.emit('game:new',{seed:racingSeedFor(contractId),racingSession:true,starter:fit.starter,racingDrive:fit.drive,
    racingLivery:career.liveryId||'factory',racingCareer:{cups:career.cups}});
  return true;
}

export const raceBoardScreen={
  id:'raceBoard',
  mount(rootEl,ctx){
    injectDeckplate();injectRaceBoardLayouts();injectOrrery();rootEl.replaceChildren();rootEl.classList.add('k-screen','race-board');
    rootEl.setAttribute('aria-label','Racing circuits');this._root=rootEl;
    const trialsTab=this._boardTab==='trials';
    const title=el('header','k-title');
    title.append(el('h1','k-display k-t-title','Circuits'),
      el('p','k-sentence',trialsTab
        ? 'Line Trials: timed courses flown fast on the Line. Medals save with your circuit records.'
        : `${RACING_CIRCUITS.length} circuits with the same ships and drives you fly in adventure.`));
    rootEl.appendChild(title);
    // Circuits and Line Trials are two views of one board: same ships, drives, ghosts and medal
    // records. Switching view never launches anything and never spends a cup ticket.
    const tabs=el('div','race-board-tools');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Board section');
    for(const [tabId,label] of [['circuits','Circuits'],['trials','Line Trials']]){
      const tab=el('button','k-word',label);tab.type='button';
      tab.dataset.boardTab=tabId;
      tab.setAttribute('aria-pressed',String((this._boardTab||'circuits')===tabId));
      tab.addEventListener('click',()=>{
        if(this._boardTab===tabId)return;
        this._boardTab=tabId;
        if(tabId==='trials'&&this._fit)this._fit.raceMode='time-trial';
        cue('confirm');this.refresh(ctx);
        rootEl.querySelector?.(`[data-board-tab="${tabId}"]`)?.focus?.({preventScroll:true});
      });
      tabs.appendChild(tab);
    }
    rootEl.appendChild(tabs);
    // Opened by flying the Circuits Gate (createRaceGateWatch below): the arrival rides the
    // screen def because pushScreen carries no payload. Consume it once; the shown arrival
    // survives this board's own refreshes and clears on unmount.
    if(this._gateArrival&&!this._arrivedGate)this._arrivedGate=this._gateArrival;
    this._gateArrival=null;
    if(this._arrivedGate)rootEl.appendChild(el('p','k-sentence','Circuits Gate — you are at the Tethys bypass start. Pick a circuit to fly it.'));
    const tools=el('div','race-board-tools');
    const restored=restoreRacingCup(storageOf());
    const fit=this._fit||(this._fit={starter:DEFAULT_STARTER_ID,drive:'standard'});
    fit.raceMode ||= restored&&restored.status!=='complete'?'cup':'race'; fit.raceDifficulty ||= 'club';
    if(trialsTab)fit.raceMode='time-trial';
    fit.raceGhostEnabled=ctx.state?.settings?.gameplay?.racingGhost!==false;
    const cup=currentRacingCup(),continuing=cup&&cup.status!=='complete';
    if(fit.raceMode==='cup'&&continuing){fit.starter=cup.starter;fit.raceDifficulty=cup.difficulty;}
    const choose=(caption,key,rows)=>{
      const label=el('label','k-sentence',`${caption} `),select=el('select','k-word');
      select.setAttribute('aria-label',caption);
      for(const row of rows){const option=el('option','',row.name);option.value=row.id;select.appendChild(option);}
      select.value=fit[key];
      select.dataset.fitKey=key;
      select.addEventListener('change',()=>{
        fit[key]=select.value;
        if(key==='raceMode'){
          this.refresh(ctx);
          rootEl.querySelector?.('[data-fit-key="raceMode"]')?.focus?.({preventScroll:true});
        }
      });
      label.appendChild(select);tools.appendChild(label);
      return select;
    };
    choose('Race format','raceMode',RACING_MODES).disabled=trialsTab;
    choose('Opponent level','raceDifficulty',RACING_DIFFICULTIES).disabled=fit.raceMode==='time-trial'||(fit.raceMode==='cup'&&continuing);
    choose('Circuit ship','starter',NEW_GAME_STARTERS).disabled=fit.raceMode==='cup'&&continuing;
    choose('Circuit drive','drive',RACING_DRIVES);
    const ghost=el('button','k-word');ghost.type='button';
    const ghostLabel=()=>{const value=fit.raceGhostEnabled?'on':'off';ghost.textContent=`Ghost: ${value}`;
      ghost.setAttribute('aria-label',`Show personal ghost: ${value}`);ghost.setAttribute('aria-pressed',String(fit.raceGhostEnabled));};
    ghost.title='Show your compatible personal-best flight alongside this run.';
    ghostLabel();ghost.addEventListener('click',()=>{
      fit.raceGhostEnabled=!fit.raceGhostEnabled;
      ctx.state.settings ||= {};ctx.state.settings.gameplay ||= {};ctx.state.settings.gameplay.racingGhost=fit.raceGhostEnabled;
      ctx.bus.emit('settings:changed',{section:'gameplay',key:'racingGhost',value:fit.raceGhostEnabled});ghostLabel();
    });tools.appendChild(ghost);
    const view=el('button','k-word');view.type='button';
    // The key help rides the verb it fires as the deckplate key chip — never a floating
    // block over the cards. The sentence it replaced stays as the chip's account of itself.
    const viewKey=el('kbd','dp-kbd',promptText('steeringView'));
    view.title='Chase or overhead in free flight. Missions that lock the view give yours back.';
    const cameraNames = { overhead: 'Overhead', racing: 'Third person', auto: 'Auto' };
    const viewLabel = () => {
      const mode = preferredSteeringView(ctx?.state?.settings);
      view.textContent = `Camera · ${cameraNames[mode]}`;
      view.appendChild(viewKey);
    };
    viewLabel();
    view.addEventListener('click',()=>{
      const cur=preferredSteeringView(ctx?.state?.settings);
      setSteeringView(ctx?.state,ctx?.bus,STEERING_VIEWS[(STEERING_VIEWS.indexOf(cur)+1)%STEERING_VIEWS.length]);viewLabel();
    });
    const back=el('button','k-word',menuBackLabel(rootEl));back.type='button';back.addEventListener('click',()=>{cue('close');pop(ctx);});
    tools.append(view,back);rootEl.appendChild(tools);
    rootEl.appendChild(el('p','k-sentence',trialsTab
      ? 'Solo timed runs. Plant a Pin at each marked anchor, swing the turn on the Line, and release into the next leg. The medal pace is set for swung turns — brake through every turn and the gold is gone. Try again after any finish.'
      : RACING_MODES.find(row=>row.id===fit.raceMode).description+' Temporary flights lend your selected fit. Sprint accelerates harder; Endurance favors long straights. Solo runs in your campaign sector use your current ship.'));
    let cupProgress = null;
    const nextHeat = continuing ? CUP_HEATS[cup.nextHeat] : null;
    if(fit.raceMode==='cup'){
      const progress=el('section','race-board-result dp-glass');progress.setAttribute('aria-label','Circuit cup');
      cupProgress = progress;
      progress.append(el('h2','k-t-sub',cup?.status==='complete'?`${cup.medal.toUpperCase()} CUP · ${cup.points}/18 POINTS`:'THE THREE-COURSE CUP'),
        el('p','k-sentence','First / second / third earn 6 / 3 / 1 points. Gold 15 · Silver 9 · Bronze 3. No campaign credits are spent or awarded.'));
      if(cup)for(const heat of cup.results)progress.appendChild(el('p','k-sentence',`${heat.name} · place ${heat.position} · ${formatRaceTime(heat.elapsedS)} · ${heat.points} ${pluralWord(heat.points, 'point', 'points')}`));
      if(nextHeat){
        progress.appendChild(el('p','k-sentence',`Heat ${cup.nextHeat+1}/3 · ${nextHeat.name}`));
        const end=el('button','k-word','End cup');end.type='button';end.addEventListener('click',()=>{abandonRacingCup();this.refresh(ctx);});progress.appendChild(end);
      }
      const best=readRacingCareer(storageOf()).cups[fit.raceDifficulty];
      if(best)progress.appendChild(el('p','k-sentence',`Local cup best: ${best.points}/18 · ${best.medal} · ${best.finishes} completed`));
      if(cup?.status==='complete'&&cup.saved===false)progress.appendChild(el('p','k-sentence','Cup finished. This browser could not store the result.'));
      rootEl.appendChild(progress);
    }
    const current=activeRaceMission(ctx?.state);
    if(current)rootEl.appendChild(el('p','k-sentence','A race is active. Finish it or use Leave run in the flight instrument before joining another.'));
    // One guarded launch path for START and the in-flight retry: the guard drops before the
    // first await so a double click can never stage two launches.
    const launch=async(contractId,level,from='.race-board-launch',launchFit=fit)=>{
      if(this._launching)return;
      this._launching=true;
      rootEl.querySelectorAll('.race-board-launch,.race-board-retry').forEach(b=>{b.disabled=true;});
      cue('confirm');
      let launched=false;
      try{launched=await runContract(ctx,contractId,level,{...launchFit});}finally{
        this._launching=false;
        if(this._root){
          this.refresh(ctx);
          // Back/Escape on the confirm (or a refused arm) leaves focus on a control the refresh
          // just replaced; put a keyboard or pad player back on the key they pressed.
          const root=this._root,active=globalThis.document?.activeElement;
          if(!launched&&root&&!(active&&typeof root.contains==='function'&&root.contains(active))){
            const key=root.querySelector?.(from);
            if(key&&!key.disabled)try{key.focus({preventScroll:true});}catch{/* detached or hidden */}
          }
        }
      }
    };
    const result=lastRacingResult();
    if(result&&result.raceMode==='time-trial'&&result.status!=='dnf'&&Number.isFinite(result.raceElapsedS)&&!result.medalChecked){
      const levelId=result.levelId||raceContractById(result.racingContractId)?.levelId;
      const awarded=awardCourseMedal({levelId,elapsedS:result.raceElapsedS,raceMode:'time-trial'},storageOf());
      if(awarded?.ok||awarded?.reason==='no_medal'||awarded?.reason==='not_time_trial')result.medalChecked=true;
    }
    if(result){
      const receipt=el('section','race-board-result dp-glass');receipt.setAttribute('aria-label','Last circuit result');
      receipt.append(el('h2','k-t-sub',result.status==='dnf'?'RUN ENDED':`LAST FINISH / ${formatRaceTime(result.raceElapsedS)}`),
        ...(result.racePosition?[el('p','k-sentence',`POSITION ${result.racePosition} / ${result.raceEntrants}`)]:[]),
        el('p','k-sentence',`${String(result.raceBand||'complete').toUpperCase()} · ${result.raceClean?'Clean run':'Unranked run'}`),
        el('p','k-sentence',(result.raceLapTimesS||[]).map((t,i)=>`Lap ${i+1} ${formatRaceTime(t)}`).join(' · ')));
      if(result.raceGhostSaved){
        const saved=()=>receipt.appendChild(el('p','k-sentence','New personal-best ghost saved.'));
        const write=racingStorage()?.flush?.();
        if(write)write.then(status=>{if(status.ok)saved();});
        else saved();
      }
      if(result.precisionBest>1)receipt.appendChild(el('p','k-sentence',`Best precision chain: ${result.precisionBest} gates.`));
      for(const pilot of result.raceStandings||[])receipt.appendChild(el('p','k-sentence',
        `${pilot.position}. ${pilot.name} · ${pilot.status==='finished'?formatRaceTime(pilot.elapsedS):pilot.status==='dnf'?'Did not finish':'Still on course when you finished'}`));
      if(result.status==='dnf')receipt.appendChild(el('p','k-sentence','The run ended without a finish. Select the course to try again; your clean best is safe.'));
      const contract=raceContractById(result.racingContractId),level=contract&&raceLevelById(contract.levelId);
      const cupResult = result.raceMode === 'cup';
      const retryableHeat = cupResult && result.status === 'dnf' && cup?.status === 'ready'
        && cup.id === result.raceCupId && cup.ticket === result.raceCupTicket
        && nextHeat?.contractId === contract?.id;
      if (level && (!cupResult || retryableHeat)) {
        const recordedMode = RACING_MODES.find(mode => mode.id === result.raceMode)?.id;
        const recordedDifficulty = RACING_DIFFICULTIES.find(row => row.id === result.raceDifficulty)?.id;
        const retryFit = {
          ...fit,
          raceMode: recordedMode || fit.raceMode,
          raceDifficulty: retryableHeat ? cup.difficulty : (recordedDifficulty || fit.raceDifficulty),
          starter: retryableHeat ? cup.starter : fit.starter,
        };
        const rerunsInFlight=retryFit.raceMode==='time-trial'&&level.temporaryOnly!==true&&!isRacingCorridorSession(ctx.state);
        const retry=el('button','k-word race-board-retry','Try again');retry.type='button';
        retry.disabled=!!current||!!this._launching||!inFlight(ctx)||!!ctx.state.ui?.docked||ctx.state.world?.currentSectorId!==level.sectorId;
        retry.title=rerunsInFlight?`Try again with your current ship.`:`Start ${level.name} in a new circuit flight.`;
        retry.addEventListener('click',()=>launch(contract.id,level,'.race-board-retry',retryFit));receipt.appendChild(retry);
      }
      rootEl.appendChild(receipt);
    }
    const records=readRaceRecords(racingStorage()),ghosts=listRacingGhosts(racingStorage()),stories=circuitContracts();
    const modeRow=RACING_MODES.find(row=>row.id===fit.raceMode);
    // One selectable entry per authored contract, in level order. Cup mode lists practices
    // only and keeps the existing next-heat eligibility rule. The six sector circuits are
    // Time-trial-only: Pack race and Cup can select the card to read it, never launch it.
    const entries=[];
    if(trialsTab){
      // One entry per Line Trial, flown through its level's practice contract as a solo
      // time trial: the ordinary launch, timing, ghost and medal-record path, unchanged.
      for(const trial of LINE_TRIALS){
        const level=raceLevelById(trial.levelId),course=courseForLevel(trial.levelId);
        const row=practiceContractForLevel(trial.levelId);
        if(!level||!course||!row)continue;
        const offer=racingOfferFor(row.id);
        entries.push({contractId:row.id,level,course,contract:row,offer,
          eligible:!!offer,timeTrialOnly:level.temporaryOnly===true,title:trial.name,trial});
      }
    }else for(const level of RACING_CIRCUITS){
      const course=courseForLevel(level.id);
      if(!course)continue;
      const contracts=[practiceContractForLevel(level.id),
        ...(fit.raceMode==='cup'?[]:stories.filter(row=>row.levelId===level.id))].filter(Boolean);
      for(const row of contracts){
        const offer=racingOfferFor(row.id);
        const timeTrialOnly=level.temporaryOnly===true;
        const eligible=!!offer&&!(timeTrialOnly&&fit.raceMode!=='time-trial')
          &&(fit.raceMode!=='cup'||level.id===CUP_HEATS[continuing?cup.nextHeat:0]?.levelId);
        const title = row.practice ? course.courseName : row.title;
        entries.push({contractId:row.id,level,course,contract:row,offer,eligible,timeTrialOnly,title});
      }
    }
    this._entries=entries;
    // Selection is transient screen state: never a launch, never a ticket, never persisted.
    if(!entries.some(e=>e.contractId===this._selectedContractId&&e.eligible)){
      const preferred=continuing?CUP_HEATS[cup.nextHeat]?.contractId:null;
      const fallback=entries.find(e=>e.contractId===preferred&&e.eligible)
        ||entries.find(e=>e.eligible&&e.contract.practice);
      this._selectedContractId=fallback?fallback.contractId:null;
    }
    // The start panel stays pinned while the cards scroll (raceBoardLayouts .race-board-start):
    // a pick on the last card must still see START and its status line.
    const startPanel=el('section','race-board-result race-board-start dp-glass');
    startPanel.setAttribute('aria-label','Selected event');
    const startTitle=el('h2','k-t-sub'),startMeta=el('p','k-sentence'),startStatus=el('p','k-sentence');
    startStatus.setAttribute('role','status');
    const start=el('button','race-board-launch','START');start.type='button';
    start.setAttribute('aria-label','Start the selected event');
    dressLampKey(start);
    const startWord = start.querySelector('.orr-lampkey__word') || start;
    const selectControls=new Map();
    const plotControls=new Map();
    const applySelection=()=>{
      const entry=entries.find(e=>e.contractId===this._selectedContractId)||null;
      for(const [id,button] of selectControls)button.setAttribute('aria-pressed',String(!!entry&&id===entry.contractId));
      for(const [id,plot] of plotControls)plot.setAttribute('aria-pressed',String(entry?.contractId===id));
      const heatIndex=entry?CUP_HEATS.findIndex(heat=>heat.levelId===entry.level.id):-1;
      startTitle.textContent=entry?entry.title:'No event selected';
      const courseName = entry && (entry.trial ? entry.course.courseName : (!entry.contract.practice ? entry.course.courseName : ''));
      const heatLabel = fit.raceMode === 'cup' && heatIndex >= 0
        ? `Heat ${heatIndex + 1} of ${CUP_HEATS.length}` : '';
      startMeta.textContent = [courseName, modeRow.name, heatLabel].filter(Boolean).join(' · ');
      const startHeat = fit.raceMode === 'cup' && entry?.eligible && heatIndex >= 0;
      const action = startHeat ? `Start Heat ${heatIndex + 1}` : 'Start';
      startWord.textContent = action;
      start.setAttribute('aria-label', startHeat ? action : 'Start the selected event');
      startStatus.textContent=!entry?'Select an event to start.'
        :current?'A race is active. Finish it before starting another.'
        :entry.eligible?'Ready to start.'
        :entry.timeTrialOnly?'Select Time trial to fly this circuit.'
        :'Cup heats run in order. Finish the current heat to open this one.';
      start.disabled=!!current||!!this._launching||!entry||!entry.eligible;
    };
    start.addEventListener('click',()=>{
      const entry=entries.find(e=>e.contractId===this._selectedContractId);
      if(!entry||start.disabled)return;
      launch(entry.contractId,entry.level);
    });
    startPanel.append(startTitle,startMeta,start,startStatus);
    this._selectControls=selectControls;
    const grid=el('div','race-board-grid');
    const select=contractId=>{this._selectedContractId=contractId;applySelection();};
    const boardRows=trialsTab
      ? LINE_TRIALS.map(trial=>({trial,level:raceLevelById(trial.levelId)}))
      : RACING_CIRCUITS.map(level=>({level}));
    for(const [index,{level,trial}] of boardRows.entries()){
      if(!level)continue;
      const course=courseForLevel(level.id);
      if(!course)continue;
      // ONE card per circuit. The map, the description and the course facts belong to the place and
      // are said once; the events flown there are rows inside it. (The board used to print a full
      // card per event, so a circuit with four events was four cards with the same map and text.)
      const levelEntries=entries.filter(e=>e.level===level);
      if(levelEntries.length){
        const card=el('section','race-board-course dp-plate');
        card.dataset.levelId=level.id;
        card.appendChild(el('p','k-sentence',trial?`Line Trial ${index+1} · ${course.courseName}`:`Circuit ${index+1}`));
        card.appendChild(el('h2','k-t-sub',trial?trial.name:level.name));
        const map=createRacingMap(course.gates,`${trial?trial.name:level.name} start and finish`);
        // The map is a second way to select the course's standard event. It
        // shares the same selection and never arms, charges or launches a race.
        const primary=levelEntries.find(e=>e.trial||e.contract.practice);
        if(map && primary){
          const plot=el('button','race-board-plot');
          plot.type='button';
          plot.dataset.plotId=primary.contractId;
          plot.setAttribute('aria-label',trial ? `Select ${trial.name}` : `Select practice on ${level.name}`);
          plot.addEventListener('click',()=>select(primary.contractId));
          plot.appendChild(map.element);
          plotControls.set(primary.contractId,plot);
          card.appendChild(plot);
        }else if(map)card.appendChild(map.element);
        card.append(el('p','k-sentence',trial?trial.blurb:level.blurb),
          el('p','k-sentence',`${formatDistance(course.courseLengthWU)} per lap · ${course.gates.length-1} legs`));
        if(trial)card.appendChild(el('p','k-sentence',`Pin posts inside gates ${trial.anchors.map(anchor=>anchor.gateIndex+1).join(', ')}: plant a Pin just inside each marked turn, swing it on the Line, and let go toward the next gate. A swing keeps the speed that braking for the corner would lose.`));
        const pieces=trial?null:racingSetPieceDefinitions(course.courseId);
        if(pieces)card.appendChild(el('p','k-sentence',`Rocks beside the course can be swung on with the Line. ${pieces.crossing?'Watch for the scheduled cargo crossing; the amber ring marks a refuge.':pieces.wave?'Read the debris warning, then take a gap or wait in the amber refuge.':pieces.shutter?'A customs shutter closes the main cut; the green service lane stays open.':'Follow the marked line through the technical turns.'}`));
        if(fit.raceMode==='time-trial'&&course.medalTimes){
          const times=course.medalTimes;
          card.appendChild(el('p','k-sentence',`Medal times · Gold ${formatRaceTime(times.gold)} · Silver ${formatRaceTime(times.silver)} · Bronze ${formatRaceTime(times.bronze)}`));
          const earned=readRacingCareer(storageOf()).medals?.[level.id];
          if(earned)card.appendChild(el('p','k-sentence',`Your medal: ${earned.medal}`));
        }
        const events=el('div','race-board-events');
        for(const entry of levelEntries){
          const {contractId,contract:row,offer,eligible,timeTrialOnly,title}=entry;
          const eventRow=el('div','race-board-event');
          eventRow.dataset.contractId=contractId;
          const entryLabel=entry.trial?entry.title:(row.practice?'Practice':title);
          const pickList=words([{action:contractId,label:entryLabel}],{system:'light',
            ariaLabel:`Select event on ${level.name}`,onPick:()=>select(contractId)});
          const pickButton=pickList.querySelector&&pickList.querySelector('button');
          if(pickButton){pickButton.setAttribute('aria-label',entry.trial?`Select ${entryLabel}`:(row.practice?`Select ${title}`:`Select ${title} on ${level.name}`));selectControls.set(contractId,pickButton);}
          eventRow.appendChild(pickList);
          if (!row.practice) eventRow.appendChild(el('p','k-sentence',row.summary));
          const recordPrefix=offer&&raceRecordKey(offer.params);
          const fitTimes=recordPrefix?Object.entries(records).filter(([key])=>key.startsWith(`${recordPrefix}:fit5-`)
            &&(fit.raceMode==='time-trial'?!key.includes(':pack-'):key.endsWith(`:pack-${fit.raceDifficulty}`))).map(([,time])=>time):[];
          const best=fitTimes.length?Math.min(...fitTimes):null;
          eventRow.appendChild(el('p','k-sentence',`${row.laps} ${pluralWord(row.laps, 'lap', 'laps')} · ${row.practice?'your camera setting':'third-person camera'} · ${Number.isFinite(best)?`best ${formatRaceTime(best)}`:'no clean time yet'}`));
          if(timeTrialOnly&&fit.raceMode!=='time-trial'){
            eventRow.appendChild(el('p','k-sentence','Select Time trial to fly this circuit.'));
          }else if(fit.raceMode==='cup'&&!eligible){
            const heatIndex=CUP_HEATS.findIndex(heat=>heat.levelId===level.id);
            eventRow.appendChild(el('p','k-sentence',heatIndex>=0&&heatIndex<(cup?.nextHeat||0)
              ?`Cup heat ${heatIndex+1} of ${CUP_HEATS.length} — already finished.`
              :`Cup heat ${heatIndex+1>=0?heatIndex+1:CUP_HEATS.length} of ${CUP_HEATS.length} — finish the current heat to unlock.`));
          }
          events.appendChild(eventRow);
        }
        card.appendChild(events);
        grid.appendChild(card);
      }
      // Personal ghosts belong to the course, so their controls render once per course
      // rather than once per contract on that course.
      const tapes=ghosts.filter(t=>t.courseId===course.courseId);
      if(!trial&&tapes.length){
        const saved=el('section','race-board-course dp-plate');
        saved.append(el('p','k-sentence',`CIRCUIT 0${index+1} · ${course.courseName}`),el('h2','k-t-sub',`Personal ghosts · ${level.name}`));
        for(const tape of tapes){
          const row=el('div','race-board-contract');
          row.appendChild(el('p','k-sentence',`PERSONAL GHOST · ${tape.hullId.replace(/^ship_/,'')} · ${formatRaceTime(tape.elapsedS)}`));
          const exportButton=el('button','k-word','Export ghost');exportButton.type='button';
          exportButton.addEventListener('click',()=>{
            const json=exportRacingGhostByKey(racingStorage(),tape.key);if(!json)return;
            const url=URL.createObjectURL(new Blob([json],{type:'application/json'})),link=document.createElement('a');
            link.href=url;link.download=`spaceface-${course.courseId}-ghost.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),0);
          });
          const remove=el('button','k-word','Delete ghost');remove.type='button';remove.addEventListener('click',async()=>{
            const storage=racingStorage();
            const outcome=clearRacingGhostByKey(storage,tape.key);
            if(outcome.ok && (await storage.flush?.())?.ok!==false)this.refresh(ctx);else ctx.bus.emit('toast',{text:'This browser could not delete the ghost.',kind:'warn',ttl:3});
          });row.append(exportButton,remove);saved.appendChild(row);
        }
        grid.appendChild(saved);
      }
    }
    // A continuing cup puts the next action before its standings and last result.
    rootEl.insertBefore(startPanel, nextHeat ? cupProgress : null);
    rootEl.appendChild(grid);
    applySelection();
    const career=readRacingCareer(storageOf()),paint=el('section','race-board-result dp-glass');
    paint.setAttribute('aria-label','Earned circuit paint');
    paint.append(el('h2','k-t-sub','Wear your finish'),el('p','k-sentence','Finish a cup to earn paint. Bronze 3 · Silver 9 · Gold 15 points, at any opponent level. Paint changes no handling stats.'));
    const paintLabel=el('label','k-sentence','Circuit paint '),paintSelect=el('select','k-word');
    paintSelect.setAttribute('aria-label','Circuit paint');
    for(const cosmetic of RACING_COSMETICS){
      const unlocked=racingCosmeticUnlocked(cosmetic,career),option=el('option','',cosmetic.name+(unlocked?'':` · ${cosmetic.points} points to unlock`));
      option.value=cosmetic.id;option.disabled=!unlocked;paintSelect.appendChild(option);
    }
    paintSelect.value=career.liveryId||'factory';
    const paintNote=el('p','k-sentence','Your selection is fitted before the next temporary circuit launches.');
    paintSelect.addEventListener('change',()=>{
      if(selectRacingLivery(paintSelect.value,storageOf())){
        paintNote.textContent=`${racingCosmeticFor(paintSelect.value,readRacingCareer(storageOf())).name} selected for your next circuit.`;
      }else{paintSelect.value=readRacingCareer(storageOf()).liveryId||'factory';paintNote.textContent='This browser could not store your paint selection.';}
    });
    paintLabel.appendChild(paintSelect);paint.append(paintLabel,paintNote);
    if(inFlight(ctx)&&!isRacingCorridorSession(ctx.state)){
      const apply=el('button','k-word','Apply to adventure ship');apply.type='button';
      apply.addEventListener('click',()=>{
        const cosmetic=racingCosmeticFor(paintSelect.value,readRacingCareer(storageOf()));
        ctx.bus.emit('ui:setShipAppearance',{appearance:cosmetic.appearance});
        paintNote.textContent=`${cosmetic.name} applied to your current ship. Save your adventure to keep it.`;
      });paint.appendChild(apply);
    }
    rootEl.appendChild(paint);
    rootEl.appendChild(renderRacingRecognition(storageOf()));
    rootEl.appendChild(el('p','k-sentence','Fly through gates in order. In pack races, hold a matching line behind a rival to build draft; braking breaks it. Recovery keeps the clock running and excludes the attempt from clean best times. Records separate fitted ships, contract, lap count and course revision. Changing your fit during a run excludes it from clean records.'));
    // the board root is the scroller: its fold and extent cursor follow every rebuild's height, so
    // the last course card dissolves at the rim ("more below") instead of hard-cutting its
    // sentence mid-glyph (bench 1440x900)
    syncScrollExtent(rootEl);
  },
  // Screens are cached after mount; refresh on every reopen so records and results never stale.
  onShow(){this._arriving=true;},
  refresh(ctx){
    if(!this._root)return;
    // screenManager calls onShow before refresh on every show, so an open consumes the arrival
    // pass here; a fit or ghost change inside the board refreshes without onShow and stays still.
    const arriving=this._arriving;this._arriving=false;
    this.mount(this._root,ctx);
    if(arriving)this._arriveIn();
  },
  // Arrival (ORRERY §3.5): title, tools, mode note, cup/receipt/start plate, then each course
  // card, paint, recognition and the flying rules — each rising in turn.
  _arriveIn(){
    const rootEl=this._root;
    if(!rootEl||reducedMotion())return;
    const units=[];
    for(const unit of rootEl.children){
      if(unit.classList&&unit.classList.contains('race-board-grid'))units.push(...unit.children);
      else units.push(unit);
    }
    stagger(units,{base:40,step:45});
    for(const unit of units)unit.classList.add('orr-rise');
  },
  unmount(){if(this._root)this._root.replaceChildren();this._root=null;
    this._entries=null;this._selectControls=null;this._selectedContractId=null;this._launching=false;
    this._boardTab=null;
    this._gateArrival=null;this._arrivedGate=null;},
  dispose(){this.unmount();},
  update(){},
};

// --- The Circuits Gate: racing as a place in the world -------------------------------------
// The gate POI lives in src/data/sectors.js (poi_tethys_race_gate, sector-local pos on the
// Tethys bypass). The flight HUD ticks this watch every frame (racingHud.frame, the same
// always-live racing instrument that pushes this board after a circuit result); flying into
// the ring edge-triggers the board open, with the gate position passed on the screen def
// (pushScreen carries no payload). The title Circuits door stays as the second way in.
export const RACE_GATE_POI_ID='poi_tethys_race_gate';
export const RACE_GATE_RADIUS_WU=90;

let _raceGateSite=null;
export function raceGateSite(){
  if(_raceGateSite)return _raceGateSite;
  for(const sector of SECTORS){
    const poi=(sector.pois||[]).find(row=>row&&row.id===RACE_GATE_POI_ID);
    if(!poi)continue;
    const local={x:Number(poi.pos?.x)||0,z:Number(poi.pos?.z)||0};
    _raceGateSite={sectorId:sector.id,poiId:poi.id,name:poi.name||'Circuits Gate',local,
      global:sectorLocalToGlobalForSector(local,sector.id)};
    return _raceGateSite;
  }
  return null;
}

export function playerInsideRaceGate(state,site=raceGateSite()){
  if(!state||!site||state.world?.currentSectorId!==site.sectorId)return false;
  const player=state.entities?.get?.(state.playerId);
  if(!player?.pos||player.alive===false)return false;
  const dx=Number(player.pos.x)-site.global.x,dz=Number(player.pos.z)-site.global.z;
  return Number.isFinite(dx)&&Number.isFinite(dz)&&dx*dx+dz*dz<=RACE_GATE_RADIUS_WU*RACE_GATE_RADIUS_WU;
}

function raceGateCanOpen(state,screens){
  if(!state||state.mode!=='flight'||state.ui?.docked)return false;
  if(state.run?.kind==='survival'||isRacingCorridorSession(state))return false;
  if(activeRaceMission(state))return false;
  if(screens?.isOpen?.()||screens?.top?.())return false;
  return true;
}

export function createRaceGateWatch({screens}={}){
  let inside=false;
  return {
    tick(state){
      const site=raceGateSite();
      const nowInside=playerInsideRaceGate(state,site);
      const entered=nowInside&&!inside;
      inside=nowInside; // latch on the transition itself: a blocked entry never fires late
      if(!entered||!site||!raceGateCanOpen(state,screens))return false;
      raceBoardScreen._gateArrival={poiId:site.poiId,sectorId:site.sectorId,name:site.name,pos:{...site.global}};
      screens?.pushScreen?.('raceBoard');
      return true;
    },
    destroy(){inside=false;},
  };
}
