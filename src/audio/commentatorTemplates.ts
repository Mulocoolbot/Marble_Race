import type { CommentaryEmotion, CommentatorSpeakerId } from './commentatorEngine';

export type CommentaryTemplateCategory =
  | 'solo_qualifying'
  | 'midfield_duel'
  | 'steep_descent_speed'
  | 'corner_weather_analysis'
  | 'live_standings_shift'
  | 'emergency_marble_drama'
  | 'final_lap_countdown'
  | 'duo_banter'
  | 'podium_battle'
  | 'charge_from_back'
  | 'track_record_pace'
  | 'biome_track_craft';

export interface CommentaryTemplateContext {
  readonly trackName: string;
  readonly hostLocation: string;
  readonly leaderLabel: string;
  readonly runnerUpLabel: string;
  readonly challengerLabel: string;
  readonly targetLabel: string;
  readonly sectorDesc: string;
  readonly weatherLabel: string;
  readonly gapStr: string;
  readonly lapNumber: number;
  readonly totalLaps: number;
  readonly lapsRemaining: number;
  readonly qualifyingTimeStr: string;
  readonly poleTimeStr: string;
  readonly positionNum: number;
  readonly runnerSlot: number;
  readonly totalRunners: number;
  readonly pointsText: string;
  readonly biomeLabel?: string;
  readonly thirdPlaceLabel?: string;
  readonly moverLabel?: string;
  readonly gridStartNum?: number;
  readonly positionsGained?: number;
  readonly fastestLapStr?: string;
  readonly trackRecordStr?: string;
  readonly recordDeltaStr?: string;
  readonly previousSpeakerName?: string;
}

export interface CommentaryTemplateEntry {
  readonly id: string;
  readonly speaker: CommentatorSpeakerId;
  readonly emotion: CommentaryEmotion;
  readonly render: (ctx: CommentaryTemplateContext) => string;
}

export interface RaceTemplateTracker {
  readonly usedTemplateIds: ReadonlySet<string>;
  pickNext(
    category: CommentaryTemplateCategory,
    preferredIds?: readonly string[],
  ): CommentaryTemplateEntry;
  markUsed(id: string): void;
  hasUsed(id: string): boolean;
  getUsedIds(): readonly string[];
  reset(): void;
}

const biomeOf = (c: CommentaryTemplateContext): string => c.biomeLabel ?? 'the stadium arena';
const p3Of = (c: CommentaryTemplateContext): string => c.thirdPlaceLabel ?? c.challengerLabel;
const moverOf = (c: CommentaryTemplateContext): string => c.moverLabel ?? c.targetLabel;
const gainedOf = (c: CommentaryTemplateContext): number => c.positionsGained ?? 3;
const gridOf = (c: CommentaryTemplateContext): number => c.gridStartNum ?? Math.max(4, c.positionNum + 3);
const fastestOf = (c: CommentaryTemplateContext): string => c.fastestLapStr ?? c.qualifyingTimeStr;
const recordOf = (c: CommentaryTemplateContext): string => c.trackRecordStr ?? c.poleTimeStr;
const deltaOf = (c: CommentaryTemplateContext): string => c.recordDeltaStr ?? '0.18';

export const COMMENTARY_TEMPLATE_CATEGORIES: Readonly<
  Record<CommentaryTemplateCategory, readonly CommentaryTemplateEntry[]>
> = {
  solo_qualifying: [
    {
      id: 'sq-01',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Solo qualifying run ${c.runnerSlot} of ${c.totalRunners}: ${c.targetLabel} launches down the opening chute at ${c.trackName}!`,
    },
    {
      id: 'sq-02',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `${c.targetLabel} has clean track all to themselves on this flying lap — pure pace against the clock.`,
    },
    {
      id: 'sq-03',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Provisional pole! ${c.targetLabel} stops the qualifying clock at ${c.qualifyingTimeStr} around ${c.trackName}!`,
    },
    {
      id: 'sq-04',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `That ${c.qualifyingTimeStr} benchmark from ${c.targetLabel} puts real pressure on the remaining qualifiers!`,
    },
    {
      id: 'sq-05',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `${c.targetLabel} clocks ${c.qualifyingTimeStr} — good enough for P${c.positionNum} on the provisional grid!`,
    },
    {
      id: 'sq-06',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Looking at the sector traces, ${c.targetLabel} carried serious exit speed through ${c.sectorDesc} in ${c.weatherLabel}.`,
    },
    {
      id: 'sq-07',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Next onto the starting gate is ${c.targetLabel}, chasing ${c.leaderLabel}'s provisional pole of ${c.poleTimeStr}.`,
    },
    {
      id: 'sq-08',
      speaker: 'elena',
      emotion: 'calm',
      render: () =>
        `Every tenth matters in solo qualifying — one clean apex here separates front-row glory from the midfield.`,
    },
    {
      id: 'sq-09',
      speaker: 'alex',
      emotion: 'urgent',
      render: (c) =>
        `Disaster in qualifying for ${c.targetLabel}! No clean lap recorded — they will start from the back row!`,
    },
    {
      id: 'sq-10',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `With ${c.leaderLabel} sitting on provisional pole at ${c.poleTimeStr}, ${c.targetLabel} needs a fearless final sector.`,
    },
    {
      id: 'sq-11',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `${c.targetLabel} attacks the steep downhill drop — all alone against the stopwatch in ${c.hostLocation}!`,
    },
    {
      id: 'sq-12',
      speaker: 'elena',
      emotion: 'analytical',
      render: () =>
        `Because each marble runs solo without traffic or conveyor delays, this grid order reflects pure raw speed.`,
    },
  ],

  midfield_duel: [
    {
      id: 'md-01',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Wheel-to-wheel in the midfield! ${c.challengerLabel} dives inside ${c.targetLabel} separated by just ${c.gapStr} seconds!`,
    },
    {
      id: 'md-02',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Watch the battle for P${c.positionNum} — ${c.challengerLabel} is using the outer banking to carry extra momentum.`,
    },
    {
      id: 'md-03',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Side by side through ${c.sectorDesc}! Neither ${c.targetLabel} nor ${c.challengerLabel} is giving an inch!`,
    },
    {
      id: 'md-04',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `That midfield pack is nose-to-tail! Only ${c.gapStr} seconds between ${c.targetLabel} and ${c.challengerLabel}.`,
    },
    {
      id: 'md-05',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Great racing further back in the order as ${c.challengerLabel} shadows ${c.targetLabel} into ${c.sectorDesc}.`,
    },
    {
      id: 'md-06',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `${c.challengerLabel} spotted a slight wobble from ${c.targetLabel} on entry and closed right onto their tail.`,
    },
    {
      id: 'md-07',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Sparks fly in the fight for P${c.positionNum}! ${c.challengerLabel} pulls alongside ${c.targetLabel} down the chute!`,
    },
    {
      id: 'md-08',
      speaker: 'elena',
      emotion: 'calm',
      render: (c) =>
        `Midfield points are precious over a 70-race season — ${c.targetLabel} is defending P${c.positionNum} with everything they have.`,
    },
    {
      id: 'md-09',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Look at the run ${c.challengerLabel} is getting! Just ${c.gapStr} seconds behind ${c.targetLabel} on Lap ${c.lapNumber}!`,
    },
    {
      id: 'md-10',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `A clean exit from ${c.sectorDesc} could hand ${c.challengerLabel} a double overtake if the pack bunches up ahead.`,
    },
    {
      id: 'md-11',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Three-wide tension brewing around P${c.positionNum} as ${c.challengerLabel} pressures ${c.targetLabel} at ${c.trackName}!`,
    },
    {
      id: 'md-12',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Notice how ${c.targetLabel} hugs the inside kerb while ${c.challengerLabel} sweeps high to keep rolling speed.`,
    },
  ],

  steep_descent_speed: [
    {
      id: 'sd-01',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Blistering velocity! ${c.leaderLabel} unleashes pure gravity down the steep chute at ${c.trackName}!`,
    },
    {
      id: 'sd-02',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `You can see the speed trails lighting up as ${c.leaderLabel} hits peak downhill pace through ${c.sectorDesc}.`,
    },
    {
      id: 'sd-03',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Flat out down the plunge! ${c.leaderLabel} rides the boost strip and stretches the gap to ${c.runnerUpLabel}!`,
    },
    {
      id: 'sd-04',
      speaker: 'elena',
      emotion: 'calm',
      render: () =>
        `Gravity does the heavy lifting here — keeping a straight line off the crest buys huge terminal velocity.`,
    },
    {
      id: 'sd-05',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `What a launch down the steep straight! ${c.targetLabel} picks up massive momentum on Lap ${c.lapNumber}!`,
    },
    {
      id: 'sd-06',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Look at how smoothly ${c.leaderLabel} hits the compression at the bottom without bouncing off the low guardrail.`,
    },
    {
      id: 'sd-07',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Pure downhill rocket speed from ${c.leaderLabel}! ${c.runnerUpLabel} is working overtime to stay in touch!`,
    },
    {
      id: 'sd-08',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Carrying speed out of ${c.sectorDesc} is worth tenths per lap — ${c.leaderLabel} nailed the entry angle.`,
    },
    {
      id: 'sd-09',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `The rumble strips are firing up the pack as ${c.targetLabel} charges down the elevation drop in ${c.hostLocation}.`,
    },
    {
      id: 'sd-10',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `That steep chute is where races are won — ${c.leaderLabel} looks unstoppable at full tilt!`,
    },
    {
      id: 'sd-11',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Lightning pace from ${c.leaderLabel} on Lap ${c.lapNumber}, slicing through the air at ${c.trackName}!`,
    },
    {
      id: 'sd-12',
      speaker: 'elena',
      emotion: 'analytical',
      render: () =>
        `At these speeds, a single brush against the outer barrier can scrub momentum and invite a lunge behind.`,
    },
  ],

  corner_weather_analysis: [
    {
      id: 'cw-01',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Through ${c.sectorDesc} in ${c.weatherLabel}, watch how ${c.leaderLabel} threads the apex cleanly without sliding wide.`,
    },
    {
      id: 'cw-02',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `${c.trackName} really tests balance here — ${c.sectorDesc} demands discipline in ${c.weatherLabel}.`,
    },
    {
      id: 'cw-03',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `With ${c.weatherLabel} shaping surface grip, smooth arcs through ${c.sectorDesc} beat aggressive wall-bounces every time.`,
    },
    {
      id: 'cw-04',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `The grandstands in ${c.hostLocation} are buzzing as the field navigates ${c.sectorDesc} on Lap ${c.lapNumber}.`,
    },
    {
      id: 'cw-05',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Notice how the marble-height walls through ${c.sectorDesc} reward precision — touch the lip too hard and you risk a trip over.`,
    },
    {
      id: 'cw-06',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `What a technical sequence! ${c.leaderLabel} dances through ${c.sectorDesc} while ${c.runnerUpLabel} hunts for an opening.`,
    },
    {
      id: 'cw-07',
      speaker: 'elena',
      emotion: 'calm',
      render: (c) =>
        `Track evolution in ${c.weatherLabel} favors marbles that settle early before diving into ${c.sectorDesc}.`,
    },
    {
      id: 'cw-08',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Every lap around ${c.trackName} brings a fresh puzzle at ${c.sectorDesc} as the pack spreads across the camber.`,
    },
    {
      id: 'cw-09',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `${c.targetLabel} takes a brave late line into ${c.sectorDesc}, trusting the banking to hold in ${c.weatherLabel}.`,
    },
    {
      id: 'cw-10',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Look at the rhythm through ${c.sectorDesc} — ${c.leaderLabel} is making ${c.weatherLabel} look effortless right now!`,
    },
    {
      id: 'cw-11',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Exiting ${c.sectorDesc} cleanly sets up the run toward the lower section; ${c.runnerUpLabel} needs every millimeter of speed.`,
    },
    {
      id: 'cw-12',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `From the commentary booth, you can hear the crowd gasp every time two marbles graze walls inside ${c.sectorDesc}.`,
    },
  ],

  live_standings_shift: [
    {
      id: 'ls-01',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Live timing check on Lap ${c.lapNumber}: ${c.leaderLabel} leads ${c.runnerUpLabel} by ${c.gapStr} seconds.${c.pointsText}`,
    },
    {
      id: 'ls-02',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `${c.targetLabel} is on a charge! Climbing up to P${c.positionNum} and reshaping the live points picture!`,
    },
    {
      id: 'ls-03',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `If the order holds to the flag, ${c.leaderLabel} banks maximum points toward the qualification cutoff.${c.pointsText}`,
    },
    {
      id: 'ls-04',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Halfway rhythm at ${c.trackName}: ${c.leaderLabel} out front, ${c.runnerUpLabel} holding firm in P2.`,
    },
    {
      id: 'ls-05',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `The gap at the front sits at ${c.gapStr} seconds — close enough that one slow conveyor exit could flip P1.`,
    },
    {
      id: 'ls-06',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Big mover alert! ${c.targetLabel} surges past traffic into P${c.positionNum} on Lap ${c.lapNumber} of ${c.totalLaps}!`,
    },
    {
      id: 'ls-07',
      speaker: 'elena',
      emotion: 'calm',
      render: (c) =>
        `${c.runnerUpLabel} is managing the chase patiently, keeping ${c.leaderLabel} within ${c.gapStr} seconds.${c.pointsText}`,
    },
    {
      id: 'ls-08',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Every position on this timing tower matters! ${c.targetLabel} fights to lock down P${c.positionNum} points.`,
    },
    {
      id: 'ls-09',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Look at the championship implications: ${c.leaderLabel} controlling Lap ${c.lapNumber} puts huge pressure on the chasing rivals.${c.pointsText}`,
    },
    {
      id: 'ls-10',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `${c.leaderLabel} has stretched the margin to ${c.gapStr} seconds over ${c.runnerUpLabel} as we tick through Lap ${c.lapNumber}.`,
    },
    {
      id: 'ls-11',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Watch ${c.targetLabel} in P${c.positionNum} — strong sector pace is pulling them right back into podium contention!`,
    },
    {
      id: 'ls-12',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Clean running at the top of the tower in ${c.hostLocation}, with ${c.leaderLabel} setting the benchmark pace.`,
    },
  ],

  emergency_marble_drama: [
    {
      id: 'em-01',
      speaker: 'elena',
      emotion: 'urgent',
      render: (c) =>
        `Yellow flag! ${c.targetLabel} has stalled on track — the Emergency Marble is deployed to clear the blockage!`,
    },
    {
      id: 'em-02',
      speaker: 'alex',
      emotion: 'urgent',
      render: (c) =>
        `Drama in the sector! ${c.targetLabel} is stuck fast, and here comes the heavyweight Emergency Marble on a rescue run!`,
    },
    {
      id: 'em-03',
      speaker: 'elena',
      emotion: 'urgent',
      render: (c) =>
        `Yellow flags waving as ${c.targetLabel} loses momentum — Race Control fires the Emergency Marble down the chute!`,
    },
    {
      id: 'em-04',
      speaker: 'alex',
      emotion: 'urgent',
      render: (c) =>
        `Hold on! ${c.targetLabel} is stranded off the racing line, bringing the Emergency Marble into action immediately!`,
    },
    {
      id: 'em-05',
      speaker: 'elena',
      emotion: 'urgent',
      render: (c) =>
        `Incident alert on Lap ${c.lapNumber}: ${c.targetLabel} has come to a halt, triggering Emergency Marble intervention!`,
    },
    {
      id: 'em-06',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Watch out upstream! The heavier Emergency Marble is barreling down to nudge ${c.targetLabel} back into the race!`,
    },
    {
      id: 'em-07',
      speaker: 'elena',
      emotion: 'urgent',
      render: (c) =>
        `Clock is ticking for ${c.targetLabel} under Yellow Flag — they need that Emergency Marble impact before falling a full lap behind.`,
    },
    {
      id: 'em-08',
      speaker: 'alex',
      emotion: 'urgent',
      render: (c) =>
        `Trouble for ${c.targetLabel}! Stalled in the barrier pocket while the Emergency Marble drops in to break the jam!`,
    },
    {
      id: 'em-09',
      speaker: 'elena',
      emotion: 'urgent',
      render: (c) =>
        `Sector caution at ${c.trackName}! ${c.targetLabel} is motionless, and the rescue marble is already rolling!`,
    },
    {
      id: 'em-10',
      speaker: 'alex',
      emotion: 'urgent',
      render: (c) =>
        `Pure physics rescue underway! The Emergency Marble hunts down stranded ${c.targetLabel} to clear the track!`,
    },
    {
      id: 'em-11',
      speaker: 'elena',
      emotion: 'urgent',
      render: (c) =>
        `Yellow Flag active while the conveyor stays running — ${c.targetLabel} is relying on the Emergency Marble for survival.`,
    },
    {
      id: 'em-12',
      speaker: 'alex',
      emotion: 'urgent',
      render: (c) =>
        `Heart-stopping moment for ${c.targetLabel} fans as the Emergency Marble rockets toward the incident zone!`,
    },
  ],

  final_lap_countdown: [
    {
      id: 'fl-01',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Final lap! ${c.leaderLabel} begins the last tour around ${c.trackName} with the conveyor shutting down behind the pack!`,
    },
    {
      id: 'fl-02',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Three laps remaining at ${c.trackName}! ${c.leaderLabel} holds P1 over ${c.runnerUpLabel} by ${c.gapStr} seconds!`,
    },
    {
      id: 'fl-03',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Two laps to go! ${c.leaderLabel} leads the charge into the closing stretch with ${c.runnerUpLabel} giving chase!`,
    },
    {
      id: 'fl-04',
      speaker: 'elena',
      emotion: 'explosive',
      render: (c) =>
        `Only ${c.lapsRemaining} laps left! Every corner from here on is all-or-nothing in ${c.hostLocation}!`,
    },
    {
      id: 'fl-05',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Finish Cam locked on the downhill line! Here comes ${c.leaderLabel} hurtling toward the chequered flag!`,
    },
    {
      id: 'fl-06',
      speaker: 'elena',
      emotion: 'explosive',
      render: (c) =>
        `The conveyor belt has stopped for the final dash — straight down to the finish banner for ${c.leaderLabel}!`,
    },
    {
      id: 'fl-07',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Final lap sprint! ${c.leaderLabel} versus ${c.runnerUpLabel} — one last plunge down ${c.trackName} to decide it all!`,
    },
    {
      id: 'fl-08',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `No second chances on Lap ${c.totalLaps}! ${c.leaderLabel} just needs to keep it clean through the final corners!`,
    },
    {
      id: 'fl-09',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `We are inside the final three laps now — ${c.runnerUpLabel} is throwing everything at ${c.leaderLabel} for victory!`,
    },
    {
      id: 'fl-10',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Two laps left on the counter and tension is sky-high — ${c.leaderLabel} protects a ${c.gapStr}-second cushion!`,
    },
    {
      id: 'fl-11',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Hold your breath! ${c.leaderLabel} sweeps into the final sector with the Finish Cam waiting at the line!`,
    },
    {
      id: 'fl-12',
      speaker: 'elena',
      emotion: 'explosive',
      render: (c) =>
        `Down the final straight they come! ${c.leaderLabel} leads the pack straight toward the chequered banner!`,
    },
  ],

  duo_banter: [
    {
      id: 'db-01',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Elena, look at the pace ${c.leaderLabel} is carrying through ${c.sectorDesc} — can anyone live with that speed right now?`,
    },
    {
      id: 'db-02',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Alex, the telemetry says ${c.runnerUpLabel} is actually matching them in the lower chutes, just losing tenths on entry.`,
    },
    {
      id: 'db-03',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `You called it before lights out, Elena — ${c.weatherLabel} here in ${c.hostLocation} is turning ${c.trackName} into a pure chess match.`,
    },
    {
      id: 'db-04',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Exactly right, Alex, and watch ${p3Of(c)} lurking in third — they are quietly waiting for the top two to trip each other up.`,
    },
    {
      id: 'db-05',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Elena, what makes ${c.sectorDesc} so treacherous on Lap ${c.lapNumber} when twenty-two marbles compress into one lane?`,
    },
    {
      id: 'db-06',
      speaker: 'elena',
      emotion: 'analytical',
      render: () =>
        `It is all about exit angle, Alex. One bump off the barrier scrubs speed all the way down to the conveyor lift.`,
    },
    {
      id: 'db-07',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `I love how ${biomeOf(c)} frames this battle — Elena, how much does the conveyor cycle reset the gaps?`,
    },
    {
      id: 'db-08',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `It bunches the midfield slightly, Alex, which is why ${c.leaderLabel}'s ${c.gapStr}-second margin is never truly safe.`,
    },
    {
      id: 'db-09',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Listen to that crowd roar in ${c.hostLocation}! Elena, have you seen a tighter front-running duel this season?`,
    },
    {
      id: 'db-10',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Not since the opening regional rounds, Alex! ${c.leaderLabel} and ${c.runnerUpLabel} are trading hundredths every sector.`,
    },
    {
      id: 'db-11',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Championship standings are shifting live underneath us, Elena — every single point out of ${c.trackName} could swing qualification.`,
    },
    {
      id: 'db-12',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `And that is why nobody is settling for safe lines today, Alex. Look at ${c.challengerLabel} still diving for gaps on Lap ${c.lapNumber}!`,
    },
  ],

  podium_battle: [
    {
      id: 'pb-01',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Podium scrap heating up! ${c.leaderLabel}, ${c.runnerUpLabel}, and ${p3Of(c)} are separated by fractions at ${c.trackName}!`,
    },
    {
      id: 'pb-02',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Watch P2 and P3 closely — ${p3Of(c)} has a cleaner run off ${c.sectorDesc} and is sizing up ${c.runnerUpLabel}!`,
    },
    {
      id: 'pb-03',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Nose-to-tail for the lead! ${c.runnerUpLabel} is just ${c.gapStr} seconds behind ${c.leaderLabel} heading into ${c.sectorDesc}!`,
    },
    {
      id: 'pb-04',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Three marbles in the frame for podium hardware! ${c.leaderLabel} cannot afford a single bobble with ${c.runnerUpLabel} right there.`,
    },
    {
      id: 'pb-05',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `What a fight for the rostrum in ${c.hostLocation}! ${p3Of(c)} defends P3 tooth and nail on Lap ${c.lapNumber}!`,
    },
    {
      id: 'pb-06',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `${c.runnerUpLabel} keeps probing the outside line, trying to carry extra exit velocity past ${c.leaderLabel}.`,
    },
    {
      id: 'pb-07',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Big momentum swing at the front! ${c.leaderLabel} answers ${c.runnerUpLabel}'s charge with a blistering middle sector!`,
    },
    {
      id: 'pb-08',
      speaker: 'elena',
      emotion: 'calm',
      render: (c) =>
        `Top three points separate the title contenders from the chasers — ${p3Of(c)} knows P3 today is pure championship gold.`,
    },
    {
      id: 'pb-09',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Closing fast! ${c.runnerUpLabel} trims the gap to ${c.gapStr} seconds while ${p3Of(c)} stalks both leaders!`,
    },
    {
      id: 'pb-10',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Notice how ${c.leaderLabel} brakes into the apex cleanly while ${c.runnerUpLabel} rides the high camber to stay attached.`,
    },
    {
      id: 'pb-11',
      speaker: 'alex',
      emotion: 'explosive',
      render: (c) =>
        `Electric podium battle on Lap ${c.lapNumber}! One brave dive through ${c.sectorDesc} could reshuffle P1, P2, and P3!`,
    },
    {
      id: 'pb-12',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Every lap ${c.leaderLabel} survives ahead of ${c.runnerUpLabel} is another tactical win in ${c.weatherLabel}.`,
    },
  ],

  charge_from_back: [
    {
      id: 'cb-01',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `What a charge from the back! ${moverOf(c)} started P${gridOf(c)} on the grid and has already stormed up ${gainedOf(c)} places!`,
    },
    {
      id: 'cb-02',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Driver of the race so far: ${moverOf(c)} is slicing through traffic from P${gridOf(c)}, picking off rivals in ${c.sectorDesc}!`,
    },
    {
      id: 'cb-03',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Unstoppable recovery drive! ${moverOf(c)} climbs ${gainedOf(c)} spots since lights out and is still hunting more!`,
    },
    {
      id: 'cb-04',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `Starting back in P${gridOf(c)} only fired up ${moverOf(c)} — they are carrying ruthless pace through the midfield pack.`,
    },
    {
      id: 'cb-05',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Look at ${moverOf(c)} carving forward! Up ${gainedOf(c)} positions on the timing tower around ${c.trackName}!`,
    },
    {
      id: 'cb-06',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `${moverOf(c)} avoided every early bottleneck off the grid and turned P${gridOf(c)} into a real points-scoring comeback.`,
    },
    {
      id: 'cb-07',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Keep watching ${moverOf(c)} — up ${gainedOf(c)} places already on Lap ${c.lapNumber}, and their sector splits are still climbing.`,
    },
    {
      id: 'cb-08',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Climbing from P${gridOf(c)} requires fearless overtakes in ${c.weatherLabel}; ${moverOf(c)} is making every lunge stick.`,
    },
    {
      id: 'cb-09',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Comeback story of the round! ${moverOf(c)} rockets ${gainedOf(c)} places up the order in ${c.hostLocation}!`,
    },
    {
      id: 'cb-10',
      speaker: 'elena',
      emotion: 'excited',
      render: (c) =>
        `If ${moverOf(c)} keeps gaining ground at this rate from P${gridOf(c)}, nobody ahead of them can relax.`,
    },
  ],

  track_record_pace: [
    {
      id: 'tr-01',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Comparing live telemetry to the All-Time Track Record of ${recordOf(c)}: ${c.leaderLabel} is pushing within ${deltaOf(c)} seconds of circuit history!`,
    },
    {
      id: 'tr-02',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Blistering lap times at ${c.trackName}! ${fastestOf(c)} on the live clock is threatening the ${recordOf(c)} all-time benchmark!`,
    },
    {
      id: 'tr-03',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `The circuit record at ${c.trackName} stands at ${recordOf(c)}, and ${c.leaderLabel}'s ${fastestOf(c)} pace shows how fast this surface is running.`,
    },
    {
      id: 'tr-04',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Purple-sector threat! ${c.targetLabel} is flying on Lap ${c.lapNumber}, chasing down that ${recordOf(c)} track benchmark!`,
    },
    {
      id: 'tr-05',
      speaker: 'elena',
      emotion: 'calm',
      render: (c) =>
        `Even in ${c.weatherLabel}, the front-runners are posting ${fastestOf(c)} laps — remarkably close to the Hall of Fame mark of ${recordOf(c)}.`,
    },
    {
      id: 'tr-06',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Every tenth counts for the Hall of Fame bonus point! ${c.leaderLabel} is just ${deltaOf(c)} seconds shy of the all-time pace.`,
    },
    {
      id: 'tr-07',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Clean air makes all the difference when hunting ${recordOf(c)} — ${c.leaderLabel} has clear track through ${c.sectorDesc}.`,
    },
    {
      id: 'tr-08',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `With ${fastestOf(c)} already on the timing sheets, the race for the fastest lap point is wide open in ${c.hostLocation}.`,
    },
    {
      id: 'tr-09',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Sector one and sector two are flat out today; beating ${recordOf(c)} comes down to surviving the final kink cleanly.`,
    },
    {
      id: 'tr-10',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Watch the timing purple light up! ${c.runnerUpLabel} and ${c.leaderLabel} are both running at near-record velocity!`,
    },
  ],

  biome_track_craft: [
    {
      id: 'bt-01',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Here in ${biomeOf(c)}, the elevated banking around ${c.sectorDesc} rewards smooth weight transfer over aggressive kerb hops.`,
    },
    {
      id: 'bt-02',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `What a backdrop at ${c.trackName}! Racing across ${biomeOf(c)} gives this ${c.totalLaps}-lap showdown a real stadium spectacle.`,
    },
    {
      id: 'bt-03',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Notice the wedge transitions and narrow pinch points — ${c.leaderLabel} threads the center groove while rivals drift wide.`,
    },
    {
      id: 'bt-04',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `The pack dives through the sculpted terrain of ${biomeOf(c)}, with ${c.leaderLabel} leading ${c.runnerUpLabel} into ${c.sectorDesc}!`,
    },
    {
      id: 'bt-05',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `In ${c.weatherLabel} across ${biomeOf(c)}, braking too late before the wedge chicane sends marbles skittering toward the guardrail.`,
    },
    {
      id: 'bt-06',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Look at the elevation change carved into ${c.trackName} — every lap drops the field straight past the ${c.hostLocation} landmarks.`,
    },
    {
      id: 'bt-07',
      speaker: 'elena',
      emotion: 'calm',
      render: () =>
        `The split-lane wedges reward bold line choice: take the shorter inside arc if clear, or carry sweeping speed outside.`,
    },
    {
      id: 'bt-08',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Stunning helicopter angle over ${biomeOf(c)} as twenty-two contenders snake through ${c.sectorDesc} on Lap ${c.lapNumber}!`,
    },
    {
      id: 'bt-09',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Crossing the rumble wedges at speed unsettles lighter lines, which explains why ${c.challengerLabel} closed so fast on ${c.targetLabel}.`,
    },
    {
      id: 'bt-10',
      speaker: 'alex',
      emotion: 'calm',
      render: (c) =>
        `Built right into ${biomeOf(c)}, ${c.trackName} forces every marble to earn its speed from top gate to conveyor return.`,
    },
    {
      id: 'bt-11',
      speaker: 'elena',
      emotion: 'analytical',
      render: (c) =>
        `Look at the camber angle on exit — ${c.leaderLabel} uses the slope to slingshot cleanly onto the straight in ${c.weatherLabel}.`,
    },
    {
      id: 'bt-12',
      speaker: 'alex',
      emotion: 'excited',
      render: (c) =>
        `Championship points on the line inside ${biomeOf(c)}, and the pace around ${c.trackName} is relentless!`,
    },
  ],
};

interface ComposableSegmentBank {
  readonly openers: ReadonlyArray<{
    readonly key: string;
    readonly speaker: CommentatorSpeakerId;
    readonly emotion: CommentaryEmotion;
    readonly text: (c: CommentaryTemplateContext) => string;
  }>;
  readonly insights: ReadonlyArray<{
    readonly key: string;
    readonly text: (c: CommentaryTemplateContext) => string;
  }>;
  readonly closers: ReadonlyArray<{
    readonly key: string;
    readonly text: (c: CommentaryTemplateContext) => string;
  }>;
}

const COMPOSABLE_BANK: ComposableSegmentBank = {
  openers: [
    {
      key: 'op-lap',
      speaker: 'alex',
      emotion: 'excited',
      text: (c) => `Lap ${c.lapNumber} action at ${c.trackName}:`,
    },
    {
      key: 'op-tel',
      speaker: 'elena',
      emotion: 'analytical',
      text: (c) => `Live telemetry from ${c.sectorDesc}:`,
    },
    {
      key: 'op-duel',
      speaker: 'alex',
      emotion: 'excited',
      text: (c) => `Eyes on the battle in ${c.hostLocation}:`,
    },
    {
      key: 'op-biome',
      speaker: 'elena',
      emotion: 'calm',
      text: (c) => `Across ${biomeOf(c)} in ${c.weatherLabel}:`,
    },
    {
      key: 'op-stand',
      speaker: 'elena',
      emotion: 'analytical',
      text: (c) => `With ${c.lapsRemaining} laps left on the counter:`,
    },
    {
      key: 'op-pack',
      speaker: 'alex',
      emotion: 'calm',
      text: (c) => `Checking the timing tower on Lap ${c.lapNumber}:`,
    },
  ],
  insights: [
    {
      key: 'in-lead',
      text: (c) => `${c.leaderLabel} holds a ${c.gapStr}-second edge over ${c.runnerUpLabel}`,
    },
    {
      key: 'in-mid',
      text: (c) => `${c.challengerLabel} is sizing up ${c.targetLabel} around P${c.positionNum}`,
    },
    {
      key: 'in-p3',
      text: (c) => `${p3Of(c)} keeps both ${c.leaderLabel} and ${c.runnerUpLabel} in range`,
    },
    {
      key: 'in-charge',
      text: (c) => `${moverOf(c)} is charging forward from P${gridOf(c)}`,
    },
    {
      key: 'in-apex',
      text: (c) => `${c.targetLabel} threads ${c.sectorDesc} with textbook balance`,
    },
    {
      key: 'in-pace',
      text: (c) => `${c.leaderLabel} keeps the pace fierce against the ${recordOf(c)} benchmark`,
    },
  ],
  closers: [
    {
      key: 'cl-pts',
      text: () => `with crucial championship points hanging in the balance.`,
    },
    {
      key: 'cl-conv',
      text: () => `before the pack hits the conveyor climb again.`,
    },
    {
      key: 'cl-wx',
      text: (c) => `despite shifting grip levels in ${c.weatherLabel}.`,
    },
    {
      key: 'cl-exit',
      text: (c) => `looking for clean air out of ${c.sectorDesc}.`,
    },
    {
      key: 'cl-crowd',
      text: (c) => `while the ${c.hostLocation} crowd stays on its feet!`,
    },
    {
      key: 'cl-rec',
      text: () => `as every tenth of a second reshapes the standings.`,
    },
  ],
};

export function getAllCommentaryTemplates(): readonly CommentaryTemplateEntry[] {
  return Object.values(COMMENTARY_TEMPLATE_CATEGORIES).flat();
}

export const ALL_COMMENTARY_TEMPLATE_IDS: ReadonlySet<string> = new Set(
  getAllCommentaryTemplates().map((entry) => entry.id),
);

export const TOTAL_COMMENTARY_TEMPLATES: number = ALL_COMMENTARY_TEMPLATE_IDS.size;

export function composeUniqueFallbackEntry(
  category: CommentaryTemplateCategory,
  usedIds: ReadonlySet<string>,
  seedCursor: number,
): CommentaryTemplateEntry {
  const { openers, insights, closers } = COMPOSABLE_BANK;
  const totalCombos = openers.length * insights.length * closers.length;

  for (let offset = 0; offset < totalCombos; offset += 1) {
    const idx = (Math.abs(seedCursor) + offset) % totalCombos;
    const oIdx = idx % openers.length;
    const iIdx = Math.floor(idx / openers.length) % insights.length;
    const cIdx = Math.floor(idx / (openers.length * insights.length)) % closers.length;

    const opener = openers[oIdx]!;
    const insight = insights[iIdx]!;
    const closer = closers[cIdx]!;
    const id = `comp-${category}-${opener.key}-${insight.key}-${closer.key}`;
    if (!usedIds.has(id)) {
      return {
        id,
        speaker: opener.speaker,
        emotion: opener.emotion,
        render: (ctx) => `${opener.text(ctx)} ${insight.text(ctx)} ${closer.text(ctx)}`,
      };
    }
  }

  let seq = Math.max(1, seedCursor);
  while (usedIds.has(`comp-${category}-seq-${seq}`)) {
    seq += 1;
  }
  const opener = openers[seq % openers.length]!;
  const insight = insights[(seq * 3) % insights.length]!;
  const closer = closers[(seq * 5) % closers.length]!;
  return {
    id: `comp-${category}-seq-${seq}`,
    speaker: opener.speaker,
    emotion: opener.emotion,
    render: (ctx) => `${opener.text(ctx)} ${insight.text(ctx)} ${closer.text(ctx)}`,
  };
}

/**
 * Strict Per-Race Exhaustion Lock: guarantees a template ID never repeats within a single race.
 */
export function createRaceTemplateTracker(): RaceTemplateTracker {
  const usedIds = new Set<string>();
  let cursor = 0;

  return {
    usedTemplateIds: usedIds,
    pickNext(category, preferredIds) {
      const pool = COMMENTARY_TEMPLATE_CATEGORIES[category];
      if (preferredIds && preferredIds.length > 0) {
        const preferredFresh = pool.filter(
          (entry) => preferredIds.includes(entry.id) && !usedIds.has(entry.id),
        );
        if (preferredFresh.length > 0) {
          const chosen = preferredFresh[cursor % preferredFresh.length]!;
          cursor += 1;
          usedIds.add(chosen.id);
          return chosen;
        }
      }

      const fresh = pool.filter((entry) => !usedIds.has(entry.id));
      if (fresh.length > 0) {
        const chosen = fresh[cursor % fresh.length]!;
        cursor += 1;
        usedIds.add(chosen.id);
        return chosen;
      }

      const composed = composeUniqueFallbackEntry(category, usedIds, cursor);
      cursor += 1;
      usedIds.add(composed.id);
      return composed;
    },
    markUsed(id) {
      if (id) {
        usedIds.add(id);
      }
    },
    hasUsed(id) {
      return usedIds.has(id);
    },
    getUsedIds() {
      return Array.from(usedIds);
    },
    reset() {
      usedIds.clear();
      cursor = 0;
    },
  };
}
