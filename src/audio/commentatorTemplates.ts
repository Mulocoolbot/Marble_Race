import type { CommentaryEmotion, CommentatorSpeakerId } from './commentatorEngine';

export type CommentaryTemplateCategory =
  | 'solo_qualifying'
  | 'midfield_duel'
  | 'steep_descent_speed'
  | 'corner_weather_analysis'
  | 'live_standings_shift'
  | 'emergency_marble_drama'
  | 'final_lap_countdown';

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
}

export interface CommentaryTemplateEntry {
  readonly id: string;
  readonly speaker: CommentatorSpeakerId;
  readonly emotion: CommentaryEmotion;
  readonly render: (ctx: CommentaryTemplateContext) => string;
}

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
};
