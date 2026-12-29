import { describe, expect, it } from 'vitest';
import { DEFAULT_GLIDER, XC_GLIDERS } from '../data/gliders';
import { ControlInputs, GliderSpec, LaunchSite, ThermalColumn } from '../types/flight';
import {
  buildTelemetrySnapshot,
  computeAmbientWind,
  createInitialParagliderState,
  ParagliderState,
  stepParagliderPhysics,
} from './paragliderPhysics';

// Heading and wind are both due East, so forward flight and wind drift stay on the X axis.
// With elapsedSec = 0 and z = 0 the ambient air wave is exactly zero and the wind is constant.
const SITE: LaunchSite = {
  id: 'test-site',
  name: 'Test',
  region: 'Test',
  lat: 0,
  lon: 0,
  launchAltitude: 1000,
  groundAltitude: 0,
  headingDeg: 90,
  windSpeedMs: 4,
  windDirDeg: 90,
};
const DT = 0.05;
const HANDS_OFF: ControlInputs = { left: false, right: false, brake: false, accelerate: false };
const FULL_BAR: ControlInputs = { ...HANDS_OFF, accelerate: true };
const BRAKES: ControlInputs = { ...HANDS_OFF, brake: true };
const TURN_RIGHT: ControlInputs = { ...HANDS_OFF, right: true };

interface HoverOptions {
  glider?: GliderSpec;
  inputs?: ControlInputs;
  site?: LaunchSite;
  thermals?: ThermalColumn[];
  /** Metres ahead of the launch crest (East, i.e. -X). */
  forward?: number;
  agl?: number;
  slope?: number | null;
}

/** Runs to steady state while pinned to one spot, so lift does not vary along the way. */
function settle({
  glider = DEFAULT_GLIDER,
  inputs = HANDS_OFF,
  site = SITE,
  thermals = [],
  forward = 0,
  agl = 500,
  slope = null,
}: HoverOptions = {}): ParagliderState {
  const state = createInitialParagliderState(site, glider);
  for (let i = 0; i < 400; i++) {
    state.position.set(-forward, 0, 0);
    stepParagliderPhysics(state, inputs, site, glider, thermals, 0, DT, -agl, slope);
  }
  return state;
}

const polarGlide = (s: ParagliderState) => s.airspeedMs / -s.polarSinkMs;

function thermalAt(forward: number, overrides: Partial<ThermalColumn> = {}): ThermalColumn {
  return {
    id: 'thermal',
    x: -forward,
    z: 0,
    radius: 100,
    baseY: -600,
    topY: 1200,
    strengthMs: 3,
    ...overrides,
  };
}

describe.each(XC_GLIDERS.map((g) => ({ name: `${g.brand} ${g.model}`, glider: g })))(
  '$name',
  ({ glider }) => {
    it('has an ordered speed range and a bar retention within the documented bounds', () => {
      expect(glider.minSpeedKmh).toBeLessThan(glider.trimSpeedKmh);
      expect(glider.trimSpeedKmh).toBeLessThan(glider.maxSpeedKmh);
      expect(glider.barGlideRetention).toBeGreaterThanOrEqual(0.62);
      expect(glider.barGlideRetention).toBeLessThanOrEqual(0.8);
    });

    it('launches at trim speed and trim sink', () => {
      const state = createInitialParagliderState(SITE, glider);
      expect(state.airspeedMs * 3.6).toBeCloseTo(glider.trimSpeedKmh, 6);
      expect(polarGlide(state)).toBeCloseTo(glider.glideRatio, 6);
    });

    it('holds trim speed and its rated glide ratio hands-off', () => {
      const state = settle({ glider });
      expect(state.airspeedMs * 3.6).toBeCloseTo(glider.trimSpeedKmh, 4);
      expect(polarGlide(state)).toBeCloseTo(glider.glideRatio, 4);
      expect(state.verticalSpeedMs).toBeCloseTo(state.polarSinkMs, 4);
    });

    it('covers its rated glide ratio through the air in free flight', () => {
      const state = createInitialParagliderState(SITE, glider);
      const wind = computeAmbientWind(SITE, 0);
      const steps = 600;
      for (let i = 0; i < steps; i++) {
        stepParagliderPhysics(state, HANDS_OFF, SITE, glider, [], 0, DT, -1000);
      }
      const airDistance = Math.abs(state.position.x - wind.wx * steps * DT);
      expect(airDistance / -state.position.y).toBeCloseTo(glider.glideRatio, 4);
    });

    it('reaches max speed on full bar and keeps only the retained glide', () => {
      const state = settle({ glider, inputs: FULL_BAR });
      expect(state.airspeedMs * 3.6).toBeCloseTo(glider.maxSpeedKmh, 4);
      expect(polarGlide(state)).toBeCloseTo(glider.glideRatio * glider.barGlideRetention, 4);
    });

    it('slows toward min speed and glides worse on deep brakes', () => {
      const state = settle({ glider, inputs: BRAKES });
      expect(state.airspeedMs * 3.6).toBeGreaterThanOrEqual(glider.minSpeedKmh);
      expect(state.airspeedMs * 3.6).toBeLessThan(glider.trimSpeedKmh);
      expect(polarGlide(state)).toBeLessThan(glider.glideRatio);
    });
  }
);

describe('switching between speedbar and brakes', () => {
  // Fine enough that a smooth change stays small per step, while a real jump keeps its full size.
  const FINE_DT = 0.01;

  /** Glide ratio and airspeed for each step after changing inputs from a settled state. */
  function transition(from: ControlInputs, to: ControlInputs) {
    const state = settle({ inputs: from });
    const steps = [{ glide: polarGlide(state), airspeedMs: state.airspeedMs }];
    for (let i = 0; i < 200; i++) {
      state.position.set(0, 0, 0);
      stepParagliderPhysics(state, to, SITE, DEFAULT_GLIDER, [], 0, FINE_DT, -500);
      steps.push({ glide: polarGlide(state), airspeedMs: state.airspeedMs });
    }
    return steps;
  }

  it('applies the brakes to airspeed and glide while the bar is still releasing', () => {
    const at = Math.round(0.3 / FINE_DT);
    const braked = transition(FULL_BAR, BRAKES)[at];
    const released = transition(FULL_BAR, HANDS_OFF)[at];
    expect(braked.airspeedMs).toBeLessThan(released.airspeedMs - 0.3);
    expect(braked.glide).toBeLessThan(released.glide - 1);
  });

  it.each([
    ['bar to brakes', FULL_BAR, BRAKES],
    ['brakes to bar', BRAKES, FULL_BAR],
  ])('changes the glide ratio without a sudden jump from %s', (_label, from, to) => {
    const steps = transition(from, to);
    const jumps = steps.slice(1).map((s, i) => Math.abs(s.glide - steps[i].glide));
    expect(Math.max(...jumps)).toBeLessThan(1);
  });
});

describe('turning', () => {
  it('banks toward the held side and sinks faster than straight flight', () => {
    const right = settle({ inputs: TURN_RIGHT });
    const left = settle({ inputs: { ...HANDS_OFF, left: true } });
    expect(right.bankRad).toBeGreaterThan(0);
    expect(left.bankRad).toBeCloseTo(-right.bankRad, 6);
    expect(right.polarSinkMs).toBeLessThan(settle().polarSinkMs);
  });
});

describe('telemetry glide ratio', () => {
  it('is measured over the ground, so a headwind lowers it and a tailwind raises it', () => {
    const glideWithWindFrom = (windDirDeg: number) => {
      const site = { ...SITE, windDirDeg };
      return buildTelemetrySnapshot(settle({ site }), site).glideRatio;
    };
    expect(glideWithWindFrom(90)).toBeLessThan(DEFAULT_GLIDER.glideRatio);
    expect(glideWithWindFrom(270)).toBeGreaterThan(DEFAULT_GLIDER.glideRatio);
  });
});

describe('thermal lift', () => {
  const calm = settle();

  it('adds full strength at the core, turning sink into climb', () => {
    const state = settle({ thermals: [thermalAt(0)] });
    expect(state.thermalLiftMs).toBeCloseTo(3, 6);
    expect(state.verticalSpeedMs).toBeCloseTo(calm.verticalSpeedMs + 3, 4);
    expect(state.verticalSpeedMs).toBeGreaterThan(0);
    expect(state).toMatchObject({ inThermal: true, activeThermalId: 'thermal' });
  });

  it('changes neither airspeed nor the polar glide ratio of the wing', () => {
    const state = settle({ thermals: [thermalAt(0)] });
    expect(state.airspeedMs).toBeCloseTo(calm.airspeedMs, 6);
    expect(polarGlide(state)).toBeCloseTo(polarGlide(calm), 6);
  });

  it('weakens from the core to the edge', () => {
    const lifts = [0, 25, 50, 75, 99].map(
      (d) => settle({ thermals: [thermalAt(d)] }).thermalLiftMs
    );
    expect(lifts).toEqual([...lifts].sort((a, b) => b - a));
    expect(new Set(lifts).size).toBe(lifts.length);
    expect(lifts[4]).toBeGreaterThan(0);
  });

  it('is surrounded by sinking air, with no effect further out', () => {
    const halo = settle({ thermals: [thermalAt(122)] });
    expect(halo.inThermal).toBe(false);
    expect(halo.verticalSpeedMs).toBeLessThan(calm.verticalSpeedMs - 0.2);

    const outside = settle({ thermals: [thermalAt(150)] });
    expect(outside.verticalSpeedMs).toBeCloseTo(calm.verticalSpeedMs, 6);
  });

  it.each([
    ['above the top', { topY: -1 }],
    ['below the base', { baseY: 1 }],
  ])('has no effect %s', (_label, bounds) => {
    const state = settle({ thermals: [thermalAt(0, bounds)] });
    expect(state).toMatchObject({ inThermal: false, thermalLiftMs: 0, activeThermalId: null });
    expect(state.verticalSpeedMs).toBeCloseTo(calm.verticalSpeedMs, 6);
  });

  it('enters thermalling mode only while steering without bar, and then climbs', () => {
    const thermals = [thermalAt(0)];
    const circling = settle({ thermals, inputs: TURN_RIGHT });
    expect(circling.thermalling).toBe(true);
    expect(circling.airspeedMs).toBeLessThan(calm.airspeedMs);
    expect(circling.verticalSpeedMs).toBeGreaterThan(0);

    expect(settle({ thermals }).thermalling).toBe(false);
    expect(settle({ thermals, inputs: { ...TURN_RIGHT, accelerate: true } }).thermalling).toBe(
      false
    );
    expect(settle({ inputs: TURN_RIGHT }).thermalling).toBe(false);
  });
});

describe('ridge lift', () => {
  const calm = settle();
  // Ahead of the crest peak and inside the 22-42 m AGL band where lift is strongest.
  const crest = { forward: 40, agl: 32 };

  it('forms at the launch crest when the wind blows into it', () => {
    const state = settle(crest);
    expect(state.ridgeLiftMs).toBeGreaterThan(1);
    expect(state.verticalSpeedMs).toBeCloseTo(calm.verticalSpeedMs + state.ridgeLiftMs, 4);
    expect(state.airspeedMs).toBeCloseTo(calm.airspeedMs, 6);
  });

  it('strengthens with wind speed', () => {
    const lift = (windSpeedMs: number) =>
      settle({ ...crest, site: { ...SITE, windSpeedMs } }).ridgeLiftMs;
    expect(lift(5)).toBeGreaterThan(lift(3));
  });

  it.each([
    ['the wind blows from behind', { ...crest, site: { ...SITE, windDirDeg: 270 } }],
    ['flying too high above the ground', { ...crest, agl: 100 }],
    ['flying far ahead of the crest', { ...crest, forward: 200 }],
  ])('is absent when %s', (_label, options) => {
    expect(settle(options).ridgeLiftMs).toBeCloseTo(0, 6);
  });

  it('forms on rising terrain away from the launch and grows with slope', () => {
    const lift = (slope: number) => settle({ forward: 500, agl: 32, slope }).ridgeLiftMs;
    expect(lift(0.2)).toBeGreaterThan(0);
    expect(lift(0.4)).toBeGreaterThan(lift(0.2));
    expect(lift(0)).toBe(0);
    expect(lift(-0.4)).toBe(0);
  });

  it('is capped at 2.8 m/s in strong wind', () => {
    const site = { ...SITE, windSpeedMs: 15 };
    expect(settle({ ...crest, site, slope: 0.8 }).ridgeLiftMs).toBe(2.8);
  });
});
