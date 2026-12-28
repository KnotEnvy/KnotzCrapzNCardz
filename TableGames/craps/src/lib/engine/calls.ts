import type { RollRecord } from './types';

export interface StickmanCall {
  headline: string;
  detail: string;
  slang?: string;
}

const hard: Record<number, string> = {
  4: 'Hard Four — Little Joe',
  6: 'Hard Six — Pair of Treys',
  8: 'Hard Eight — Square Pair',
  10: 'Hard Ten — Puppy Paws',
};

const calls: Record<number, string> = {
  2: 'Two Craps Two — Snake Eyes',
  3: 'Three Craps — Ace-Deuce',
  4: 'Easy Four',
  5: 'Five — Fever',
  6: 'Easy Six',
  8: 'Easy Eight',
  9: 'Nine — Center Field Nine',
  10: 'Easy Ten',
  11: 'Yo-Eleven!',
  12: 'Twelve Craps — Boxcars',
};

/** Call the decision first. A hard point winner still gets its nickname. */
export function stickmanCall(record: RollRecord): StickmanCall {
  const { d1, d2, total } = record.roll;
  const name = (d1 === d2 && hard[total]) || calls[total];
  switch (record.outcome) {
    case 'NATURAL':
      return { headline: total === 7 ? 'Seven, Winner!' : calls[11], detail: 'Front Line Winner!' };
    case 'SEVEN_OUT':
      return { headline: 'Seven Out', detail: "Line Away, Pay the Don'ts!" };
    case 'POINT_MADE':
      return { headline: `Winner ${record.pointBefore}!`, detail: 'Pay the Line, Take the Odds!', slang: name };
    case 'CRAPS':
      return { headline: name, detail: total === 12 ? "Bar the Don't" : "Line Away, Pay the Don'ts!" };
    case 'POINT_ESTABLISHED':
      return { headline: name, detail: `The point is ${total}. Odds up!` };
    case 'NEUTRAL':
      return { headline: name, detail: record.phaseBefore === 'POINT_SET'
        ? `Still looking for ${record.pointBefore}` : 'Coming out!' };
  }
}
