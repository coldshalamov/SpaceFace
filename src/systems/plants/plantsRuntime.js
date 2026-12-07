// plantsRuntime — the single registration point for every standalone plant system.
// One init/update/destroy pass-through so the browser registry, the node factory table and
// the authoritative manifest each need exactly one 'plants' entry. Traffic-family plants
// (the *Ops mixins — farBerth, mistaken, ducklings, ...) are NOT registered here: they wire
// into src/systems/traffic.js's reaction object, the established family route.
// Scope: MODE_SCOPE_COMBAT_FLIGHT (flight + swarm + yard) — plants exist in both doors.
// Single-sim ownership: imported children are singletons. The first live runtime owns each
// child until destroy(); forked sims skip those children rather than stealing subscriptions.
// Covers src/systems/plants/*.js AND src/systems/plants/mercies/*.js (recursive scan).
// radioObserverMercy.js is deliberately absent: bandRadio constructs and drives it.
// Generated from the module directory: add a module file, rerun the generator, done.

import { afterHoursCoachPlant } from './afterHoursCoach.js';
import { anselsDishPlant } from './anselsDish.js';
import { isRacingCorridorSession } from '../../world/racingCorridor.js';
import { isSwarmRuleset } from '../survivalSwarm.js';
import { getSimStepProfiler, nowNs } from '../../core/simStepProfiler.js';
import { badMagnetPlant } from './badMagnetPlant.js';
import { borrowedBoostPlant } from './borrowedBoost.js';
import { borrowedLadderPlant } from './borrowedLadder.js';
import { brokenTollPlant } from './brokenTollPlant.js';
import { broodShortcutPlant } from './broodShortcutPlant.js';
import { carriedWordPlant } from './carriedWord.js';
import { chalkSeatPlant } from './chalkSeat.js';
import { chasedThiefPlant } from './chasedThiefPlant.js';
import { coatRackPlant } from './coatRack.js';
import { coffeeHatchPlant } from './coffeeHatch.js';
import { convoyGodmotherPlant } from './convoyGodmother.js';
import { coveredWindowPlant } from './coveredWindow.js';
import { crowdCoinPlant } from './crowdCoinPlant.js';
import { darkStretchPlant } from './darkStretchPlant.js';
import { deadLanePlant } from './deadLane.js';
import { deadStickPlant } from './deadStickPlant.js';
import { dingPlant } from './dingPlant.js';
import { dutchAfterYouPlant } from './dutchAfterYou.js';
import { emptyBerthPlant } from './emptyBerthPlant.js';
import { farePoolPlant } from './farePool.js';
import { figureheadPlant } from './figureheadPlant.js';
import { firstLightPlant } from './firstLight.js';
import { freeForgePlant } from './freeForgePlant.js';
import { gateGawkerPlant } from './gateGawkerPlant.js';
import { glassPaysPlant } from './glassPays.js';
import { goodPatchPlant } from './goodPatch.js';
import { goodWordPlant } from './goodWord.js';
import { gullDronePlant } from './gullDrone.js';
import { kidMechanicPlant } from './kidMechanic.js';
import { kindCheckerPlant } from './kindChecker.js';
import { lanternLoanPlant } from './lanternLoan.js';
import { litUpPlant } from './litUpPlant.js';
import { loanerGunPlant } from './loanerGunPlant.js';
import { looseBoltsPlant } from './looseBolts.js';
import { magpieReadsPlant } from './magpieReads.js';
import { mascotPlant } from './mascotPlant.js';
import { measuringHullPlant } from './measuringHullPlant.js';
import { medicMulePlant } from './medicMulePlant.js';
import { pl269KindnessLocker } from './mercies/pl269KindnessLocker.js';
import { pl270StashedMedal } from './mercies/pl270StashedMedal.js';
import { pl271MapInTheLid } from './mercies/pl271MapInTheLid.js';
import { pl272ForwardBeacon } from './mercies/pl272ForwardBeacon.js';
import { pl364KindnessLedger } from './mercies/pl364KindnessLedger.js';
import { pl365LampGarden } from './mercies/pl365LampGarden.js';
import { pl366RegistryHatch } from './mercies/pl366RegistryHatch.js';
import { pl367LingeringLift } from './mercies/pl367LingeringLift.js';
import { pl368ThankYouSlate } from './mercies/pl368ThankYouSlate.js';
import { pl369LastAllowance } from './mercies/pl369LastAllowance.js';
import { pl370HousewarmingPart } from './mercies/pl370HousewarmingPart.js';
import { pl371LaneTithe } from './mercies/pl371LaneTithe.js';
import { pl372WreckersCourtesy } from './mercies/pl372WreckersCourtesy.js';
import { pl373HearthLamp } from './mercies/pl373HearthLamp.js';
import { mooringAlarmsPlant } from './mooringAlarms.js';
import { movingHousePlant } from './movingHousePlant.js';
import { nightBellPlant } from './nightBell.js';
import { nightlyGhostPlant } from './nightlyGhostPlant.js';
import { onTheCallPlant } from './onTheCallPlant.js';
import { oneShotShortPlant } from './oneShotShortPlant.js';
import { openDoorPlant } from './openDoorPlant.js';
import { openHatchPlant } from './openHatch.js';
import { otherSidePlant } from './otherSide.js';
import { pl02FenderBender } from './pl02FenderBender.js';
import { pl08Applause } from './pl08Applause.js';
import { pl10Getaway } from './pl10Getaway.js';
import { pl11TheFridge } from './pl11TheFridge.js';
import { pl12TheSofa } from './pl12TheSofa.js';
import { pl15BoxSeat } from './pl15BoxSeat.js';
import { pl62TheJanitor } from './pl62TheJanitor.js';
import { pl63CrowdPleaser } from './pl63CrowdPleaser.js';
import { pl66RedBarrels } from './pl66RedBarrels.js';
import { pl67TheGong } from './pl67TheGong.js';
import { pl69KilnsTip } from './pl69KilnsTip.js';
import { pl07Witness } from './pl07Witness.js';
import { pl09RecoveryTug } from './pl09RecoveryTug.js';
import { pl61Stowaway } from './pl61Stowaway.js';
import { pl64TheHeckler } from './pl64TheHeckler.js';
import { pl65LooseContainer } from './pl65LooseContainer.js';
import { pl68Leftovers } from './pl68Leftovers.js';
import { pl70HadEnough } from './pl70HadEnough.js';
import { pl13NumberStation } from './pl13NumberStation.js';
import { pl14DoNotTilt } from './pl14DoNotTilt.js';
import { pl16TwelvePointFour } from './pl16TwelvePointFour.js';
import { pl17OldRacer } from './pl17OldRacer.js';
import { pl18LostStop } from './pl18LostStop.js';
import { pl19BellsTwin } from './pl19BellsTwin.js';
import { pl20JC } from './pl20JC.js';
import { pl21Lamplighter } from './pl21Lamplighter.js';
import { pl22SlipwayKids } from './pl22SlipwayKids.js';
import { pl23AnselsQueue } from './pl23AnselsQueue.js';
import { pl24LeakingContainer } from './pl24LeakingContainer.js';
import { pl25HeadcountBoard } from './pl25HeadcountBoard.js';
import { pl26SleepingTug } from './pl26SleepingTug.js';
import { pl27RejectedPlates } from './pl27RejectedPlates.js';
import { pl28CoolantSnowball } from './pl28CoolantSnowball.js';
import { pl29CrateDice } from './pl29CrateDice.js';
import { pl30TheDoorToll } from './pl30TheDoorToll.js';
import { pl31DrillFormation } from './pl31DrillFormation.js';
import { pl32MailbagChutes } from './pl32MailbagChutes.js';
import { pl33FuneralTow } from './pl33FuneralTow.js';
import { pl34WicksWindows } from './pl34WicksWindows.js';
import { pl35PhoebeQuiet } from './pl35PhoebeQuiet.js';
import { pl36EscapePod } from './pl36EscapePod.js';
import { pl37SlippingLoad } from './pl37SlippingLoad.js';
import { pl38TugOfWar } from './pl38TugOfWar.js';
import { pl39HoldThis } from './pl39HoldThis.js';
import { pl40TailInRock } from './pl40TailInRock.js';
import { pl41GateRacer } from './pl41GateRacer.js';
import { pl42TolliverTow } from './pl42TolliverTow.js';
import { pl43JunoHeavyLoad } from './pl43JunoHeavyLoad.js';
import { pl44HeavyTrapPod } from './pl44HeavyTrapPod.js';
import { pl45LooseWasps } from './pl45LooseWasps.js';
import { pl46WreckArgument } from './pl46WreckArgument.js';
import { pl47HotContainer } from './pl47HotContainer.js';
import { pl48RockShower } from './pl48RockShower.js';
import { pl49WeddingConvoy } from './pl49WeddingConvoy.js';
import { pl50LostDrone } from './pl50LostDrone.js';
import { pl71StalledCadet } from './pl71StalledCadet.js';
import { pl72RangeDrone } from './pl72RangeDrone.js';
import { pl73RibStreetBall } from './pl73RibStreetBall.js';
import { pl74PaintPod } from './pl74PaintPod.js';
import { pl75SnaggedTender } from './pl75SnaggedTender.js';
import { pl76LighthouseBeam } from './pl76LighthouseBeam.js';
import { pl77ScarKite } from './pl77ScarKite.js';
import { pl78FoldingStall } from './pl78FoldingStall.js';
import { pl79SwingingLoad } from './pl79SwingingLoad.js';
import { pl80ScaleCheater } from './pl80ScaleCheater.js';
import { pl81WarmBuoy } from './pl81WarmBuoy.js';
import { pl82VigilLight } from './pl82VigilLight.js';
import { pl84GoodTurn } from './pl84GoodTurn.js';
import { pl85Known } from './pl85Known.js';
import { pl86Itemised } from './pl86Itemised.js';
import { pl87Copycat } from './pl87Copycat.js';
import { pl88Crowd } from './pl88Crowd.js';
import { pl89Hitchhiker } from './pl89Hitchhiker.js';
import { pl90WrongTurn } from './pl90WrongTurn.js';
import { pl91PriceOnYou } from './pl91PriceOnYou.js';
import { pl92Clean } from './pl92Clean.js';
import { pl93KilnSeven } from './pl93KilnSeven.js';
import { pl95LostProperty } from './pl95LostProperty.js';
import { pl96SomethingBig } from './pl96SomethingBig.js';
import { pl97HonestScale } from './pl97HonestScale.js';
import { pl98MirrorRock } from './pl98MirrorRock.js';
import { pl99BackInFive } from './pl99BackInFive.js';
import { pl100TheSeedling } from './pl100TheSeedling.js';
import { tumblerVaultHeistPlant } from './tumblerVaultHeist.js';
import { jobFiveMinutesLate } from './jobFiveMinutesLate.js';
import { jobBorrowedAccordingToYou } from './jobBorrowedAccordingToYou.js';
import { jobWrongAddress } from './jobWrongAddress.js';
import { jobFreeLunch } from './jobFreeLunch.js';
import { heistWholeString } from './heistWholeString.js';
import { jobBellLoad } from './jobBellLoad.js';
import { heistNinthMouthDoor } from './heistNinthMouthDoor.js';
import { jobPlateWithYourName } from './jobPlateWithYourName.js';
import { jobColdSideFurnace } from './jobColdSideFurnace.js';
import { heistWarshipPourPlate } from './heistWarshipPourPlate.js';
import { jobSecondOwnerHull } from './jobSecondOwnerHull.js';
import { jobVanesFavor } from './jobVanesFavor.js';
import { heistVanesOwnHull } from './heistVanesOwnHull.js';
import { outriderPlant } from './outriderPlant.js';
import { overtimeMugPlant } from './overtimeMug.js';
import { ownFaultPlant } from './ownFaultPlant.js';
import { pipsCountsPlant } from './pipsCounts.js';
import { pl104Inventory } from './pl104Inventory.js';
import { pl105Standoff } from './pl105Standoff.js';
import { pl106PartsSled } from './pl106PartsSled.js';
import { pl107EmptySlot } from './pl107EmptySlot.js';
import { pl124ParkedLight } from './pl124ParkedLight.js';
import { pl125UnderPaint } from './pl125UnderPaint.js';
import { pl126KeepingIt } from './pl126KeepingIt.js';
import { pl128TheSurge } from './pl128TheSurge.js';
import { pl129SomebodysCrate } from './pl129SomebodysCrate.js';
import { pl130TheStamp } from './pl130TheStamp.js';
import { pl146FirstCaller } from './pl146FirstCaller.js';
import { pl147FirstPart } from './pl147FirstPart.js';
import { pl148TheCount } from './pl148TheCount.js';
import { pl149SeedlingLean } from './pl149SeedlingLean.js';
import { pl150ItsSpot } from './pl150ItsSpot.js';
import { pl151NoPapers } from './pl151NoPapers.js';
import { pl152TheTally } from './pl152TheTally.js';
import { pl153TheMinute } from './pl153TheMinute.js';
import { pl155FairTrade } from './pl155FairTrade.js';
import { pl171Rattle } from './pl171RattleInB.js';
import { pl172ShadeMarket } from './pl172ShadeMarket.js';
import { pl173HesperLight } from './pl173HesperLight.js';
import { pl175First } from './pl175First.js';
import { pl178SlingshotHour } from './pl178SlingshotHour.js';
import { pl179KesslersNumber } from './pl179KesslersNumber.js';
import { pl180ChalkThief } from './pl180ChalkThief.js';
import { pl181HotCargo } from './pl181HotCargo.js';
import { pl182FlagTruce } from './pl182FlagTruce.js';
import { pl183TheWeather } from './pl183TheWeather.js';
import { pl190DroneRange } from './pl190DroneRange.js';
import { pl191StormLamps } from './pl191StormLamps.js';
import { pl192AgainMaybe } from './pl192AgainMaybe.js';
import { pl193OneShort } from './pl193OneShort.js';
import { pl195FixedX } from './pl195FixedX.js';
import { pl196MirrorRock } from './pl196MirrorRock.js';
import { pl199TheJug } from './pl199TheJug.js';
import { pl200TwoTaps } from './pl200TwoTaps.js';
import { pl201OddQueue } from './pl201OddQueue.js';
import { pl202KeptBerth } from './pl202KeptBerth.js';
import { pl203TheTour } from './pl203TheTour.js';
import { pl204TheHook } from './pl204TheHook.js';
import { pl205TheLitHull } from './pl205TheLitHull.js';
import { pl214PyrrhaBox } from './pl214PyrrhaBox.js';
import { pl215SomebodysStall } from './pl215SomebodysStall.js';
import { pl216BlueMinute } from './pl216BlueMinute.js';
import { pl230VennsWindow } from './pl230VennsWindow.js';
import { pl231MarshsLine } from './pl231MarshsLine.js';
import { pl232TheValidInstruction } from './pl232TheValidInstruction.js';
import { pl233TheFreshMark } from './pl233TheFreshMark.js';
import { pl234TheMiddleSeat } from './pl234TheMiddleSeat.js';
import { pl235CleanWeld } from './pl235CleanWeld.js';
import { pl236IvesMinute } from './pl236IvesMinute.js';
import { pl237HonkAtHeat } from './pl237HonkAtHeat.js';
import { pl238SeeHim } from './pl238SeeHim.js';
import { pl239RowansTap } from './pl239RowansTap.js';
import { pl245TheBellsHush } from './pl245TheBellsHush.js';
import { pl246WallTime } from './pl246WallTime.js';
import { pl247TheScandal } from './pl247TheScandal.js';
import { pl248CrossingShadow } from './pl248CrossingShadow.js';
import { pl252RegularsHour } from './pl252RegularsHour.js';
import { pl253WallDent } from './pl253WallDent.js';
import { pl258TowAlong } from './pl258TowAlong.js';
import { pl259SpareAndShare } from './pl259SpareAndShare.js';
import { pl260FiftiethVisit } from './pl260FiftiethVisit.js';
import { pl261OpenTank } from './pl261OpenTank.js';
import { pl262GatheredPile } from './pl262GatheredPile.js';
import { pl264LaneLight } from './pl264LaneLight.js';
import { pl267QueuePass } from './pl267QueuePass.js';
import { pl333NoQuestionsShelf } from './pl333NoQuestionsShelf.js';
import { pl334WindBreakChain } from './pl334WindBreakChain.js';
import { pl335DawnLine } from './pl335DawnLine.js';
import { pl336LampKeeper } from './pl336LampKeeper.js';
import { pl337HonorUrn } from './pl337HonorUrn.js';
import { pl338TowPost } from './pl338TowPost.js';
import { pl339SignalMirror } from './pl339SignalMirror.js';
import { pl340EchoCount } from './pl340EchoCount.js';
import { pl341RestringBuoys } from './pl341RestringBuoys.js';
import { pl342BleedVent } from './pl342BleedVent.js';
import { pl343LiftBell } from './pl343LiftBell.js';
import { pl344NeedsList } from './pl344NeedsList.js';
import { pl345KettleWindow } from './pl345KettleWindow.js';
import { pl346FixedRope } from './pl346FixedRope.js';
import { pl347SmallHullDrum } from './pl347SmallHullDrum.js';
import { pl348SeamKitchen } from './pl348SeamKitchen.js';
import { pl349MercyTug } from './pl349MercyTug.js';
import { pl350KeyWall } from './pl350KeyWall.js';
import { pl351SamplePad } from './pl351SamplePad.js';
import { pl352ChalkedName } from './pl352ChalkedName.js';
import { pl353CleanStamp } from './pl353CleanStamp.js';
import { pl354GoodHullRate } from './pl354GoodHullRate.js';
import { pl355TheUnit } from './pl355TheUnit.js';
import { pl356ParadeBerth } from './pl356ParadeBerth.js';
import { pl357WarmGrid } from './pl357WarmGrid.js';
import { pl358ApprenticesReturn } from './pl358ApprenticesReturn.js';
import { pl359EscortsGift } from './pl359EscortsGift.js';
import { pl360RainCheck } from './pl360RainCheck.js';
import { pl361SecondStart } from './pl361SecondStart.js';
import { pl362NameOnPlate } from './pl362NameOnPlate.js';
import { pl363FamilyRate } from './pl363FamilyRate.js';
import { radioObserverPlant } from './radioObserver.js';
import { ratRunPlant } from './ratRun.js';
import { redMinutePlant } from './redMinute.js';
import { rescueDividendPlant } from './rescueDividend.js';
import { reversedRobberyPlant } from './reversedRobberyPlant.js';
import { rungPlant } from './rungPlant.js';
import { ruthsKnockPlant } from './ruthsKnock.js';
import { sameTimeTomorrowPlant } from './sameTimeTomorrowPlant.js';
import { secondChairPlant } from './secondChair.js';
import { sennaReadsPlant } from './sennaReads.js';
import { shadowCoachPlant } from './shadowCoachPlant.js';
import { shadowPilotPlant } from './shadowPilotPlant.js';
import { sharedCabPlant } from './sharedCab.js';
import { silentMechanicsPlant } from './silentMechanics.js';
import { snaggedPodPlant } from './snaggedPod.js';
import { someonesCoursePlant } from './someonesCourse.js';
import { spareBedPlant } from './spareBed.js';
import { sponsorshipPlant } from './sponsorshipPlant.js';
import { stalledStringPlant } from './stalledStringPlant.js';
import { stillEvenPlant } from './stillEvenPlant.js';
import { surrenderDoorPlant } from './surrenderDoorPlant.js';
import { sweeperRoutePlant } from './sweeperRoutePlant.js';
import { tankerWakePlant } from './tankerWakePlant.js';
import { tapCheerPlant } from './tapCheerPlant.js';
import { theArchPlant } from './theArch.js';
import { theBrightOnePlant } from './theBrightOne.js';
import { theOldTrailPlant } from './theOldTrail.js';
import { theSamplerPlant } from './theSampler.js';
import { theShelfPlant } from './theShelf.js';
import { theWindowThatDoesntPlant } from './theWindowThatDoesnt.js';
import { threeCountPlant } from './threeCount.js';
import { tickingCratePlant } from './tickingCratePlant.js';
import { tipJarPlant } from './tipJar.js';
import { tipLinePlant } from './tipLine.js';
import { twicePlant } from './twice.js';
import { twoRopesPlant } from './twoRopes.js';
import { umbrellaCranePlant } from './umbrellaCrane.js';
import { underdogPlatePlant } from './underdogPlatePlant.js';
import { veteranSeatPlant } from './veteranSeatPlant.js';
import { veteranTapPlant } from './veteranTapPlant.js';
import { waitingLinePlant } from './waitingLinePlant.js';
import { walkingLunchPlant } from './walkingLunch.js';
import { waveBackPlant } from './waveBackPlant.js';
import { weldersSparksPlant } from './weldersSparksPlant.js';
import { windowWarmerPlant } from './windowWarmer.js';
import { yourWakePlant } from './yourWake.js';

const PLANTS = Object.freeze([
  pl02FenderBender,
  pl08Applause,
  pl10Getaway,
  pl11TheFridge,
  pl12TheSofa,
  pl15BoxSeat,
  pl62TheJanitor,
  pl63CrowdPleaser,
  pl66RedBarrels,
  pl67TheGong,
  pl69KilnsTip,
  pl07Witness,
  pl09RecoveryTug,
  pl61Stowaway,
  pl64TheHeckler,
  pl65LooseContainer,
  pl68Leftovers,
  pl70HadEnough,
  pl13NumberStation,
  pl14DoNotTilt,
  pl16TwelvePointFour,
  pl17OldRacer,
  pl18LostStop,
  pl19BellsTwin,
  pl20JC,
  pl21Lamplighter,
  pl22SlipwayKids,
  pl23AnselsQueue,
  pl24LeakingContainer,
  pl25HeadcountBoard,
  pl26SleepingTug,
  pl27RejectedPlates,
  pl28CoolantSnowball,
  pl29CrateDice,
  pl30TheDoorToll,
  pl31DrillFormation,
  pl32MailbagChutes,
  pl33FuneralTow,
  pl34WicksWindows,
  pl35PhoebeQuiet,
  pl36EscapePod,
  pl37SlippingLoad,
  pl38TugOfWar,
  pl39HoldThis,
  pl40TailInRock,
  pl41GateRacer,
  pl42TolliverTow,
  pl43JunoHeavyLoad,
  pl44HeavyTrapPod,
  pl45LooseWasps,
  pl46WreckArgument,
  pl47HotContainer,
  pl48RockShower,
  pl49WeddingConvoy,
  pl50LostDrone,
  pl71StalledCadet,
  pl72RangeDrone,
  pl73RibStreetBall,
  pl74PaintPod,
  pl75SnaggedTender,
  pl76LighthouseBeam,
  pl77ScarKite,
  pl78FoldingStall,
  pl79SwingingLoad,
  pl80ScaleCheater,
  pl81WarmBuoy,
  pl82VigilLight,
  pl84GoodTurn,
  pl85Known,
  pl86Itemised,
  pl87Copycat,
  pl88Crowd,
  pl89Hitchhiker,
  pl90WrongTurn,
  pl91PriceOnYou,
  pl92Clean,
  pl93KilnSeven,
  pl95LostProperty,
  pl96SomethingBig,
  pl97HonestScale,
  pl98MirrorRock,
  pl99BackInFive,
  pl100TheSeedling,
  tumblerVaultHeistPlant,
  jobFiveMinutesLate,
  jobBorrowedAccordingToYou,
  jobWrongAddress,
  jobFreeLunch,
  heistWholeString,
  jobBellLoad,
  heistNinthMouthDoor,
  jobPlateWithYourName,
  jobColdSideFurnace,
  heistWarshipPourPlate,
  jobSecondOwnerHull,
  jobVanesFavor,
  heistVanesOwnHull,
  afterHoursCoachPlant,
  anselsDishPlant,
  badMagnetPlant,
  borrowedBoostPlant,
  borrowedLadderPlant,
  brokenTollPlant,
  broodShortcutPlant,
  carriedWordPlant,
  chalkSeatPlant,
  chasedThiefPlant,
  coatRackPlant,
  coffeeHatchPlant,
  convoyGodmotherPlant,
  coveredWindowPlant,
  crowdCoinPlant,
  darkStretchPlant,
  deadLanePlant,
  deadStickPlant,
  dingPlant,
  dutchAfterYouPlant,
  emptyBerthPlant,
  farePoolPlant,
  figureheadPlant,
  firstLightPlant,
  freeForgePlant,
  gateGawkerPlant,
  glassPaysPlant,
  goodPatchPlant,
  goodWordPlant,
  gullDronePlant,
  kidMechanicPlant,
  kindCheckerPlant,
  lanternLoanPlant,
  litUpPlant,
  loanerGunPlant,
  looseBoltsPlant,
  magpieReadsPlant,
  mascotPlant,
  measuringHullPlant,
  medicMulePlant,
  pl269KindnessLocker,
  pl270StashedMedal,
  pl271MapInTheLid,
  pl272ForwardBeacon,
  pl364KindnessLedger,
  pl365LampGarden,
  pl366RegistryHatch,
  pl367LingeringLift,
  pl368ThankYouSlate,
  pl369LastAllowance,
  pl370HousewarmingPart,
  pl371LaneTithe,
  pl372WreckersCourtesy,
  pl373HearthLamp,
  mooringAlarmsPlant,
  movingHousePlant,
  nightBellPlant,
  nightlyGhostPlant,
  onTheCallPlant,
  oneShotShortPlant,
  openDoorPlant,
  openHatchPlant,
  otherSidePlant,
  outriderPlant,
  overtimeMugPlant,
  ownFaultPlant,
  pipsCountsPlant,
  pl104Inventory,
  pl105Standoff,
  pl106PartsSled,
  pl107EmptySlot,
  pl124ParkedLight,
  pl125UnderPaint,
  pl126KeepingIt,
  pl128TheSurge,
  pl129SomebodysCrate,
  pl130TheStamp,
  pl146FirstCaller,
  pl147FirstPart,
  pl148TheCount,
  pl149SeedlingLean,
  pl150ItsSpot,
  pl151NoPapers,
  pl152TheTally,
  pl153TheMinute,
  pl155FairTrade,
  pl171Rattle,
  pl172ShadeMarket,
  pl173HesperLight,
  pl175First,
  pl178SlingshotHour,
  pl179KesslersNumber,
  pl180ChalkThief,
  pl181HotCargo,
  pl182FlagTruce,
  pl183TheWeather,
  pl190DroneRange,
  pl191StormLamps,
  pl192AgainMaybe,
  pl193OneShort,
  pl195FixedX,
  pl196MirrorRock,
  pl199TheJug,
  pl200TwoTaps,
  pl201OddQueue,
  pl202KeptBerth,
  pl203TheTour,
  pl204TheHook,
  pl205TheLitHull,
  pl214PyrrhaBox,
  pl215SomebodysStall,
  pl216BlueMinute,
  pl230VennsWindow,
  pl231MarshsLine,
  pl232TheValidInstruction,
  pl233TheFreshMark,
  pl234TheMiddleSeat,
  pl235CleanWeld,
  pl236IvesMinute,
  pl237HonkAtHeat,
  pl238SeeHim,
  pl239RowansTap,
  pl245TheBellsHush,
  pl246WallTime,
  pl247TheScandal,
  pl248CrossingShadow,
  pl252RegularsHour,
  pl253WallDent,
  pl258TowAlong,
  pl259SpareAndShare,
  pl260FiftiethVisit,
  pl261OpenTank,
  pl262GatheredPile,
  pl264LaneLight,
  pl267QueuePass,
  pl333NoQuestionsShelf,
  pl334WindBreakChain,
  pl335DawnLine,
  pl336LampKeeper,
  pl337HonorUrn,
  pl338TowPost,
  pl339SignalMirror,
  pl340EchoCount,
  pl341RestringBuoys,
  pl342BleedVent,
  pl343LiftBell,
  pl344NeedsList,
  pl345KettleWindow,
  pl346FixedRope,
  pl347SmallHullDrum,
  pl348SeamKitchen,
  pl349MercyTug,
  pl350KeyWall,
  pl351SamplePad,
  pl352ChalkedName,
  pl353CleanStamp,
  pl354GoodHullRate,
  pl355TheUnit,
  pl356ParadeBerth,
  pl357WarmGrid,
  pl358ApprenticesReturn,
  pl359EscortsGift,
  pl360RainCheck,
  pl361SecondStart,
  pl362NameOnPlate,
  pl363FamilyRate,
  radioObserverPlant,
  ratRunPlant,
  redMinutePlant,
  rescueDividendPlant,
  reversedRobberyPlant,
  rungPlant,
  ruthsKnockPlant,
  sameTimeTomorrowPlant,
  secondChairPlant,
  sennaReadsPlant,
  shadowCoachPlant,
  shadowPilotPlant,
  sharedCabPlant,
  silentMechanicsPlant,
  snaggedPodPlant,
  someonesCoursePlant,
  spareBedPlant,
  sponsorshipPlant,
  stalledStringPlant,
  stillEvenPlant,
  surrenderDoorPlant,
  sweeperRoutePlant,
  tankerWakePlant,
  tapCheerPlant,
  theArchPlant,
  theBrightOnePlant,
  theOldTrailPlant,
  theSamplerPlant,
  theShelfPlant,
  theWindowThatDoesntPlant,
  threeCountPlant,
  tickingCratePlant,
  tipJarPlant,
  tipLinePlant,
  twicePlant,
  twoRopesPlant,
  umbrellaCranePlant,
  underdogPlatePlant,
  veteranSeatPlant,
  veteranTapPlant,
  waitingLinePlant,
  walkingLunchPlant,
  waveBackPlant,
  weldersSparksPlant,
  windowWarmerPlant,
  yourWakePlant,
]);

const CHILD_OWNERS = new WeakMap();
const ownsContext = (runtime) => Object.hasOwn(runtime, '_ctx') && runtime._ctx != null;
const RESET_EVENTS = new Set(['game:new', 'game:newGame', 'save:loaded', 'save:restoring', 'sector:exit', 'run:ended']);
// World-replacement receipts arrive after the outgoing entity table has already been discarded.
// Plant vignettes still hold bare numeric ids from that table; deleting through them there can
// kill a restored persistent actor that recycled the id. The hub suppresses removal only while
// those reset listeners run — sector teardown and ordinary despawns still clean their own bodies.
const WORLD_REPLACEMENT_RESET_EVENTS = new Set(['game:new', 'game:newGame', 'save:loaded']);

function plantDoorOf(plant) {
  const modes = plant && plant.modes;
  if (Array.isArray(modes)) {
    const hasSwarm = modes.includes('swarm');
    const hasFlight = modes.includes('flight');
    if (hasSwarm && !hasFlight) return 'swarm';
    if (hasSwarm && hasFlight) return 'all';
  }
  return 'flight';
}

function liveDoorFor(state) {
  return state && state.run && state.run.kind === 'survival' && isSwarmRuleset(state.run.ruleset)
    ? 'swarm' : 'flight';
}

// Sector activation (lean-sim D1). A plant may declare `sectors: [...]` only when its update()
// opens with a pure mode/sector guard that returns for every other sector: no write, timer,
// spawn or emit before that return. The guard stays in the plant as the source of truth; the
// declaration only lets the runtime skip a call that would have returned untouched. Plants
// without a declaration are on every sector's list. test/plants-activation.test.mjs checks
// each declaration against its plant's own guard.
function plantSectorsOf(plant) {
  const sectors = plant && plant.sectors;
  return Array.isArray(sectors) && sectors.length > 0 ? sectors : null;
}

// Adventure (flight) plants are ambient vignettes: weather, wildlife, drift. They run hashed at
// 6 Hz, each plant on one fixed tick slot out of FLIGHT_PLANT_STRIDE, handed the dt of every
// tick since its last turn. Swarm plants and event listeners stay at full rate.
export const FLIGHT_PLANT_STRIDE = 10;

/** The tick slot a flight plant runs on: FNV-1a of its name (its door index if nameless). */
export function flightPlantPhase(plant, idx) {
  const text = String((plant && plant.name) || idx);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % FLIGHT_PLANT_STRIDE;
}

// One door list narrowed to one sector, in the door list's own order. `at` keeps each entry's
// index in the door list so profiler keys and a mid-pass fallback stay aligned with it. With a
// `phases` table (the flight door) the entries are also split into one ordered bucket per slot.
function sectorListFor(doorList, sectorId, phases = null) {
  const plants = [];
  const at = [];
  const buckets = phases ? Array.from({ length: FLIGHT_PLANT_STRIDE }, () => ({ plants: [], at: [] })) : null;
  for (let i = 0; i < doorList.length; i++) {
    const sectors = plantSectorsOf(doorList[i]);
    if (sectors === null || sectors.includes(sectorId)) {
      plants.push(doorList[i]);
      at.push(i);
      if (buckets) {
        const bucket = buckets[phases[i]];
        bucket.plants.push(doorList[i]);
        bucket.at.push(i);
      }
    }
  }
  return { plants, at, buckets };
}

// The profiler row id for a walked plant, built once per list instead of per call.
function profileKeysFor(list) {
  return list.map((plant, i) => `plants.${plant.name || i}`);
}

// The ordered tick can reach every child. Isolate failures at the call so a routine update
// does not allocate a callback for each plant.
function runPlantUpdate(plant, key, dt, state, prof, profActive) {
  if (typeof plant.update !== 'function') return;
  const t0 = profActive ? nowNs() : 0;
  try {
    plant.update(dt, state);
    // Per-plant attribution (no-freeze world speed): only while the profiler is armed.
    if (profActive) prof.record(key, nowNs() - t0);
  } catch (err) {
    reportPlantFailure(plant.name, err);
  }
}

// Returns true when the plant came up clean. Init failures are logged and the child is
// simply not owned; one bad plant never takes the boot down.
function safeRun(name, fn) {
  try {
    fn();
    return true;
  } catch (err) {
    reportPlantFailure(name, err);
    return false;
  }
}

function reportPlantFailure(name, err) {
  if (typeof console !== 'undefined' && console.error) console.error('[plants] ' + name + ' lifecycle failed:', err);
}

export const plantsRuntime = {
  name: 'plants',
  init(ctx) {
    if (ownsContext(this)) return;
    this._ctx = ctx;
    this._boundPlants = [];
    // Multiplexed door-aware event hub: all 300+ plants share ONE ctx.bus subscription per
    // event name instead of ~90 individual closures on physics:impact and ~60 on entity:killed.
    // On emit, the racing-corridor check and active door ('swarm' vs 'flight') run once, and
    // only plants belonging to the active door (plus RESET_EVENTS / dual-door plants) run.
    const eventHub = new Map(); // event -> { all: [], swarm: [], flight: [], off: fn }
    this._eventHub = eventHub;

    const invokeList = (list, payload, event) => {
      if (!list || list.length === 0) return;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const suppressRemoval = WORLD_REPLACEMENT_RESET_EVENTS.has(event);
        if (suppressRemoval) this._suppressPlantEntityRemoval = true;
        try {
          entry.fn(payload, event);
        } catch (err) {
          reportPlantFailure(entry.name, err);
        } finally {
          if (suppressRemoval) this._suppressPlantEntityRemoval = false;
        }
      }
    };

    const ensureChannel = (event) => {
      let channel = eventHub.get(event);
      if (channel) return channel;
      channel = { all: [], swarm: [], flight: [], off: null };
      const dispatcher = (payload, evName) => {
        if (channel.all.length > 0) invokeList(channel.all, payload, evName);
        if (isRacingCorridorSession(ctx.state)) return;
        const doorList = liveDoorFor(ctx.state) === 'swarm' ? channel.swarm : channel.flight;
        if (doorList.length > 0) invokeList(doorList, payload, evName);
      };
      channel.off = ctx.bus.on(event, dispatcher);
      eventHub.set(event, channel);
      return channel;
    };

    const removeFromBucket = (event, channel, bucket, record) => {
      const idx = bucket.indexOf(record);
      if (idx >= 0) bucket.splice(idx, 1);
      if (channel.all.length === 0 && channel.swarm.length === 0 && channel.flight.length === 0) {
        if (typeof channel.off === 'function') channel.off();
        eventHub.delete(event);
      }
    };

    const makePlantBus = (door, plantName) => {
      const plantBus = Object.create(ctx.bus);
      plantBus.on = (event, listener, options) => {
        if (options != null) {
          return ctx.bus.on(event, RESET_EVENTS.has(event) ? listener : (payload) => {
            if (!isRacingCorridorSession(ctx.state)) return listener(payload);
            return undefined;
          }, options);
        }
        const channel = ensureChannel(event);
        const bucket = RESET_EVENTS.has(event) || door === 'all'
          ? channel.all
          : (door === 'swarm' ? channel.swarm : channel.flight);
        const record = { fn: listener, name: plantName };
        bucket.push(record);
        return () => removeFromBucket(event, channel, bucket, record);
      };
      return plantBus;
    };

    for (const plant of PLANTS) {
      if (typeof plant.init !== 'function' || CHILD_OWNERS.has(plant)) continue;
      const door = plantDoorOf(plant);
      const plantHelpers = Object.create(ctx.helpers || null);
      for (const method of ['removeEntity', 'despawnEntity']) {
        const base = ctx.helpers && ctx.helpers[method];
        if (typeof base === 'function') {
          plantHelpers[method] = (...args) => (
            this._suppressPlantEntityRemoval ? false : base.apply(ctx.helpers, args)
          );
        }
      }
      const plantContext = { ...ctx, bus: makePlantBus(door, plant.name || 'plant'), helpers: plantHelpers };
      if (safeRun(plant.name, () => plant.init(plantContext))) {
        CHILD_OWNERS.set(plant, this);
        this._boundPlants.push(plant);
      }
    }
    this._initBoundPlants = this._boundPlants;
    this._updatablePlants = this._boundPlants.filter(p => typeof p.update === 'function');
    // Per-door update lists (SIM-RATE-TIERS-BREADTH batch D): each plant declares `modes`
    // read from its own guard — 'swarm' plants check a live survival-ruleset run, the rest
    // are Adventure flight vignettes. A plant with no declaration stays on the flight list,
    // matching its `mode !== 'flight'` early return; only a declared 'swarm' entry is
    // walked during a Swarm run, so campaign vignettes cost nothing there.
    this._plantsByDoor = { flight: [], swarm: [] };
    for (const p of this._updatablePlants) {
      const door = plantDoorOf(p);
      if (door === 'swarm') {
        this._plantsByDoor.swarm.push(p);
      } else if (door === 'all') {
        this._plantsByDoor.swarm.push(p);
        this._plantsByDoor.flight.push(p);
      } else {
        this._plantsByDoor.flight.push(p);
      }
    }
    this._profileKeysByDoor = {
      flight: profileKeysFor(this._plantsByDoor.flight),
      swarm: profileKeysFor(this._plantsByDoor.swarm),
    };
    // Per-(door, sectorId) activation lists, built the first time a sector is flown.
    this._sectorLists = { flight: new Map(), swarm: new Map() };
    this._flightPhases = this._plantsByDoor.flight.map((p, i) => flightPlantPhase(p, i));
    // dt owed to each slot since it last ran; zeroed whenever the world, sector or clock jumps.
    this._flightPhaseAccumDt = new Float64Array(FLIGHT_PLANT_STRIDE);
    this._flightLast = { world: null, sector: undefined, tick: -1 };
    this._flightTickFallback = 0;
    const resetFlightClock = () => {
      if (this._flightPhaseAccumDt) this._flightPhaseAccumDt.fill(0);
      if (this._flightLast) this._flightLast.tick = -1;
    };
    this._flightResetOffs = [...RESET_EVENTS].map((event) => ctx.bus.on(event, resetFlightClock));
  },
  update(dt, state) {
    if (!ownsContext(this) || state !== this._ctx.state) return;
    if (isRacingCorridorSession(state)) return;
    const prof = getSimStepProfiler();
    const profActive = prof.active;
    if (this._boundPlants !== this._initBoundPlants) {
      const plants = this._boundPlants;
      for (let i = 0; i < plants.length; i++) {
        runPlantUpdate(plants[i], `plants.${plants[i].name || i}`, dt, state, prof, profActive);
      }
      return;
    }
    // Only plants that have an update are walked (most are event-only), only the list for
    // the live door (a survival-ruleset run walks 'swarm', everything else 'flight'), and
    // only the plants active in the live sector.
    const door = liveDoorFor(state);
    const doorList = this._plantsByDoor[door];
    const keys = this._profileKeysByDoor[door];
    const world = state.world;
    const sectorId = world ? world.currentSectorId : undefined;
    const cache = this._sectorLists[door];
    const flightDoor = door === 'flight';
    let active = cache.get(sectorId);
    if (active === undefined) {
      active = sectorListFor(doorList, sectorId, flightDoor ? this._flightPhases : null);
      cache.set(sectorId, active);
    }
    if (flightDoor) {
      this._updateFlightSlot(dt, state, active, doorList, keys, world, sectorId, prof, profActive);
      return;
    }
    const { plants, at } = active;
    for (let k = 0; k < plants.length; k++) {
      runPlantUpdate(plants[k], keys[at[k]], dt, state, prof, profActive);
      if (state.world !== world || (world && world.currentSectorId !== sectorId)) {
        // A plant moved the sector mid-pass. Every later plant gets its call, as before, so
        // its own guard reads the new sector.
        for (let i = at[k] + 1; i < doorList.length; i++) {
          runPlantUpdate(doorList[i], keys[i], dt, state, prof, profActive);
        }
        return;
      }
    }
  },
  // One tick of the hashed flight door: every slot is owed this tick's dt, the slot whose turn
  // it is runs its bucket with everything it was owed, then clears its debt.
  _updateFlightSlot(dt, state, active, doorList, keys, world, sectorId, prof, profActive) {
    const STRIDE = FLIGHT_PLANT_STRIDE;
    const owed = this._flightPhaseAccumDt;
    const last = this._flightLast;
    const tick = Number.isInteger(state.tick) ? state.tick : this._flightTickFallback++;
    const gap = tick - last.tick;
    if (last.world !== world || last.sector !== sectorId || last.tick < 0 || gap < 0 || gap > STRIDE) {
      owed.fill(0);
      for (let i = 0; i < STRIDE; i++) owed[i] += dt;
    } else {
      const span = dt * Math.max(1, gap);
      for (let i = 0; i < STRIDE; i++) owed[i] += span;
    }
    last.world = world;
    last.sector = sectorId;
    last.tick = tick;
    const slot = ((tick % STRIDE) + STRIDE) % STRIDE;
    const slotDt = owed[slot];
    const bucket = active.buckets[slot];
    const plants = bucket.plants;
    const at = bucket.at;
    for (let k = 0; k < plants.length; k++) {
      runPlantUpdate(plants[k], keys[at[k]], slotDt, state, prof, profActive);
      if (state.world !== world || (world && world.currentSectorId !== sectorId)) {
        // A plant moved the sector mid-pass. Every later plant of this slot still gets its
        // call so its own guard reads the new sector; the debt it was owed is spent.
        owed.fill(0);
        const phases = this._flightPhases;
        for (let i = at[k] + 1; i < doorList.length; i++) {
          if (phases[i] === slot) runPlantUpdate(doorList[i], keys[i], dt, state, prof, profActive);
        }
        return;
      }
    }
    owed[slot] = 0;
  },
  destroy() {
    if (!ownsContext(this)) return;
    if (this._flightResetOffs) {
      for (const off of this._flightResetOffs) if (typeof off === 'function') off();
      this._flightResetOffs = null;
    }
    this._flightPhaseAccumDt = null;
    this._flightLast = null;
    this._flightPhases = null;
    for (const plant of this._boundPlants) {
      if (CHILD_OWNERS.get(plant) !== this) continue;
      if (typeof plant.destroy === 'function') safeRun(plant.name, () => plant.destroy());
      CHILD_OWNERS.delete(plant);
    }
    if (this._eventHub) {
      for (const channel of this._eventHub.values()) {
        if (typeof channel.off === 'function') channel.off();
      }
      this._eventHub.clear();
      this._eventHub = null;
    }
    this._boundPlants = [];
    this._initBoundPlants = null;
    this._updatablePlants = null;
    this._sectorLists = null;
    this._profileKeysByDoor = null;
    this._ctx = null;
  },
};

export const PLANT_COUNT = PLANTS.length;
export default plantsRuntime;
