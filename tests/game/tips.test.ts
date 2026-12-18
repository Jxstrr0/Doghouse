// The Relief driller's lesson wells and the toolpush's fading tips: each
// lesson bites as its well file says, each tip shows when its sign appears,
// and the tips fade as the player answers them (and come back if not).

import { describe, expect, it } from "vitest";
import alarms from "../../src/data/tuning/alarms.json";
import drilling from "../../src/data/tuning/drilling.json";
import tuning from "../../src/data/tuning/tutorial.json";
import {
  createTips,
  lessonFaders,
  loadTipMemory,
  saveTipMemory,
  showingTip,
  tipLevel,
  updateTips,
  type TipMemory,
} from "../../src/game/tips";
import { tipView } from "../../src/ui/tips";
import {
  act,
  createTour,
  dragPct,
  step,
  type Inputs,
  type TourState,
} from "../../src/sim/tour";
import { WELLS } from "../../src/sim/data";
import { hasString } from "../../src/data/strings";

const usual: Inputs = {
  wobKlb: 35,
  rpm: 170,
  gpm: 850,
  mudTargetPpg: 9.2,
  chokeOpen: 0,
};

/** Plays a tour a game second at a time until `until` says stop or the hours run out. */
function play(
  tour: TourState,
  inputs: Inputs | ((tour: TourState) => Inputs),
  hours: number,
  until?: (tour: TourState) => boolean,
): void {
  for (let s = 0; s < hours * 3600; s++) {
    step(tour, typeof inputs === "function" ? inputs(tour) : inputs, 1);
    if (until?.(tour) || tour.mode === "done" || tour.lost) return;
  }
}

describe("the lesson wells", () => {
  it("are lesson wells, and the guided first tour has no tips", () => {
    expect(WELLS.cleanHole?.tutorial?.lesson).toBe("holeCleaning");
    expect(WELLS.bitTrip?.tutorial?.lesson).toBe("bitWear");
    expect(WELLS.losses?.tutorial?.lesson).toBe("losses");
    expect(createTips(createTour("first", "a"))).toBeNull();
    expect(createTips(createTour("practice", "a"))).toEqual({
      intro: null,
      open: [],
    });
    expect(createTips(createTour("cleanHole", "a"))?.intro).toBe(
      "holeCleaning",
    );
  });

  it("dirty hole: starts with the Drag lamp red, and circulating off bottom clears it", () => {
    const tour = createTour("cleanHole", "a");
    expect(dragPct(tour)).toBeGreaterThanOrEqual(alarms.drag.dangerPct);
    // The lesson's pumps are too slow for the bit to drill at all.
    const slow = { ...usual, gpm: lessonFaders("holeCleaning").gpm ?? 0 };
    play(tour, slow, 0.5);
    expect(tour.holeDepthFt).toBe(1200);
    // Off bottom, pumps up, pipe turning: Drag under amber in about two and a half hours.
    play(
      tour,
      { ...usual, wobKlb: 0 },
      3,
      (s) => dragPct(s) < alarms.drag.warnPct,
    );
    expect(dragPct(tour)).toBeLessThan(alarms.drag.warnPct);
    expect(tour.seconds / 3600).toBeLessThan(3.5);
  });

  it("tired bit: bounces on the dolomite at the lesson weight and reaches the bit call", () => {
    const tour = createTour("bitTrip", "a");
    expect(tour.bit.lifePct).toBe(40);
    const light = { ...usual, wobKlb: lessonFaders("bitWear").wobKlb ?? 0 };
    play(tour, light, 4, (s) => s.live.bitBouncing);
    expect(tour.live.bitBouncing).toBe(true);
    play(tour, usual, 8, (s) => s.bit.lifePct <= drilling.calls.bitPct);
    expect(tour.bit.lifePct).toBeLessThanOrEqual(drilling.calls.bitPct);
    expect(tour.holeDepthFt).toBeLessThan(WELLS.bitTrip?.tdFt ?? 0);
    expect(act(tour, "bitTrip")).toBe(true);
  });

  it("losing mud: the dolomite takes mud at full pumps, and easing them and lightening the mud stops it", () => {
    const tour = createTour("losses", "a");
    const heavy = { ...usual, mudTargetPpg: 10.2 };
    play(
      tour,
      heavy,
      6,
      (s) => s.live.lossBblMin * 60 >= tuning.lossBblPerHour,
    );
    expect(tour.live.lossBblMin * 60).toBeGreaterThanOrEqual(
      tuning.lossBblPerHour,
    );
    // Eased pumps take the rate down at once; lighter mud stops it once it's round.
    play(tour, { ...heavy, gpm: 500 }, 0.05);
    expect(tour.live.lossBblMin * 60).toBeLessThan(tuning.lossBblPerHour);
    play(
      tour,
      { ...usual, gpm: 500, mudTargetPpg: 9.4 },
      4,
      (s) => s.live.lossBblMin === 0 && s.mud.ppg < 9.6,
    );
    expect(tour.live.lossBblMin).toBe(0);
  });
});

describe("the toolpush tips", () => {
  const minutes = (n: number): number => n * 60;

  /** Plays the dirty-hole well with slow pumps until the pumps tip is on. */
  function slowPumps(memory: TipMemory): {
    tour: TourState;
    tips: NonNullable<ReturnType<typeof createTips>>;
  } {
    const tour = createTour("cleanHole", "a");
    const tips = createTips(tour) as NonNullable<ReturnType<typeof createTips>>;
    play(tour, { ...usual, gpm: 180 }, 1, (s) => {
      updateTips(tips, s, memory);
      return s.seconds > minutes(tuning.introMinutes) + 1;
    });
    return { tour, tips };
  }

  it("open a lesson well with its opening line, then say the tip in full with a ring", () => {
    const memory: TipMemory = {};
    const tour = createTour("cleanHole", "a");
    const tips = createTips(tour);
    expect(showingTip(tips, tour)?.key).toBe("tip.intro.holeCleaning");
    const { tour: later, tips: laterTips } = slowPumps(memory);
    expect(showingTip(laterTips, later)).toEqual({
      key: "tip.lowFlow.full",
      target: "pumps",
    });
    const view = tipView(laterTips, later, "oilfield");
    expect(view?.text).toContain("210 gpm");
    expect(tipView(laterTips, later, "metric")?.text).not.toContain("gpm");
  });

  it("fade: full, then short, then nothing, as the player answers them", () => {
    const memory: TipMemory = {};
    for (const expected of ["full", "short", null]) {
      expect(tipLevel(memory, "lowFlow")).toBe(expected);
      const { tour, tips } = slowPumps(memory);
      // Pumps up: answered, and the pumps tip goes (the dirty hole's comes next).
      play(tour, usual, 0.05, (s) => {
        updateTips(tips, s, memory);
        return false;
      });
      expect(showingTip(tips, tour)?.key ?? "").not.toContain("lowFlow");
    }
    expect(memory.lowFlow?.handled).toBe(tuning.silentAt + 1);
  });

  it("come back a step when a sign is left unanswered", () => {
    const memory: TipMemory = { lowFlow: { handled: tuning.silentAt } };
    const { tour, tips } = slowPumps(memory);
    // The player knows the pumps tip: quiet about that (the dirty hole still gets its say).
    expect(showingTip(tips, tour)?.key).toBe("tip.dirtyHole.full");
    play(
      tour,
      { ...usual, gpm: 180 },
      tuning.respondMinutes / 60 + 0.1,
      (s) => {
        updateTips(tips, s, memory);
        return false;
      },
    );
    expect(memory.lowFlow?.handled).toBe(tuning.silentAt - 1);
    expect(tipLevel(memory, "lowFlow")).toBe("short");
  });

  it("have words for every tip and lesson, in full and short", () => {
    for (const id of [
      "lowFlow",
      "dirtyHole",
      "bitBounce",
      "bitWorn",
      "losses",
    ]) {
      for (const level of ["full", "short"])
        expect(hasString(`tip.${id}.${level}`)).toBe(true);
    }
    for (const lesson of ["holeCleaning", "bitWear", "losses"])
      expect(hasString(`tip.intro.${lesson}`)).toBe(true);
  });

  it("remember the player across tours, and shrug off junk in storage", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    saveTipMemory(storage, { bitWorn: { handled: 2 } });
    expect(loadTipMemory(storage)).toEqual({ bitWorn: { handled: 2 } });
    data.set(
      "flarestack.tips.v1",
      '{"bitWorn":{"handled":"lots"},"losses":{"handled":99},"nope":{}}',
    );
    expect(loadTipMemory(storage)).toEqual({
      losses: { handled: tuning.maxHandled },
    });
    data.set("flarestack.tips.v1", "not json");
    expect(loadTipMemory(storage)).toEqual({});
    expect(loadTipMemory(null)).toEqual({});
  });
});
