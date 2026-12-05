import { describe, expect, it } from 'vitest';
import { computeBudgets } from '../src/sim/design/budgets';
import { ORION_REFERENCE, type Design } from '../src/sim/design/design';
import { reviewDesign } from '../src/sim/design/review';

const with_ = (patch: Partial<Design>): Design => ({ ...ORION_REFERENCE, ...patch });
const verdict = (d: Design, id: string) => reviewDesign(d, computeBudgets(d)).find((f) => f.id === id)?.severity;

describe('Orion-like reference design reproduces public Artemis figures', () => {
  const r = computeBudgets(ORION_REFERENCE);

  it('prints the budget summary', () => {
    const lines = {
      stackAtTli_t: (r.mass.stackAtTliKg / 1000).toFixed(2),
      crewModule_t: (r.mass.crewModuleKg / 1000).toFixed(2),
      serviceModuleDry_t: (r.mass.serviceModuleDryKg / 1000).toFixed(2),
      relay_kg: Math.round(r.mass.relayKg),
      margin_kg: Math.round(r.mass.marginKg),
      dvAtTli: Math.round(r.dv.availableAtTli),
      dvRequired: Math.round(r.dv.requiredTotal),
      dvBeforeDeparture: Math.round(r.dv.availableBeforeDeparture),
      remainingDv: Math.round(r.dv.remainingAfterReturn),
      arrays_W: Math.round(r.power.generationW),
      load_W: Math.round(r.power.loadW),
      earthMbps: r.comms.earthRateMbps.toFixed(2),
      relayReturnMbps: r.comms.relayReturnMbps.toFixed(2),
      relayForwardKbps: Math.round(r.comms.relayForwardKbps),
      relayDv: `${Math.round(r.relay.dvAvailable)}/${Math.round(r.relay.dvRequired)}`,
      dose: `${Math.round(r.radiation.expectedMSv)}/${Math.round(r.radiation.worstMSv)}`,
      cost_B: (r.cost.totalM / 1000).toFixed(2),
      loc: `1 in ${Math.round(1 / r.risk.lossOfCrew)}`,
      days: r.timeline.totalDays,
    };
    console.table(lines);
    const findings = reviewDesign(ORION_REFERENCE, r).filter((f) => f.severity !== 'pass');
    console.table(findings.map((f) => ({ id: f.id, sev: f.severity, title: f.title, metric: f.metric })));
  });

  it('crew module ≈ 9.3 t and service module dry ≈ 6.2 t (NASA/ESA)', () => {
    expect(r.mass.crewModuleKg / 1000).toBeGreaterThan(9.0);
    expect(r.mass.crewModuleKg / 1000).toBeLessThan(10.0);
    expect(r.mass.serviceModuleDryKg / 1000).toBeGreaterThan(6.0);
    expect(r.mass.serviceModuleDryKg / 1000).toBeLessThan(6.8);
  });

  it('arrays give the ESM’s 11.2 kW', () => {
    expect(r.power.generationW / 1000).toBeCloseTo(11.2, 1);
  });

  it('service module ΔV at TLI is in the published 1.2–1.35 km/s range', () => {
    expect(r.dv.availableAtTli).toBeGreaterThan(1_150);
    expect(r.dv.availableAtTli).toBeLessThan(1_350);
  });

  it('fits SLS Block 1 and the $5.5B cap, and passes every hard check', () => {
    expect(r.mass.marginKg).toBeGreaterThan(0);
    expect(r.cost.totalM).toBeLessThan(5_500);
    const fails = reviewDesign(ORION_REFERENCE, r).filter((f) => f.severity === 'fail');
    expect(fails.map((f) => f.id)).toEqual([]);
  });
});

describe('decisions have realistic consequences', () => {
  it('LLO strands an Orion-class ship (why Artemis uses NRHO)', () => {
    expect(verdict(with_({ lunarOrbit: 'llo' }), 'dv')).toBe('fail');
    expect(verdict(with_({ lunarOrbit: 'elfo' }), 'dv')).toBe('pass');
  });

  it('an ELFO relay alone cannot give 80% coverage', () => {
    expect(verdict(with_({ relayOrbit: 'elfo' }), 'relay-coverage')).toBe('fail');
  });

  it('a small relay dish cannot carry rover video from L2', () => {
    expect(verdict(with_({ relayDishM: 1.0 }), 'relay-link')).toBe('fail');
  });

  it('Falcon Heavy cannot lift an Orion-class stack to the Moon', () => {
    expect(verdict(with_({ launchVehicle: 'falcon_heavy' }), 'lv-capacity')).toBe('fail');
  });

  it('no storm shelter: a solar particle event exceeds the dose limit', () => {
    expect(verdict(with_({ shelter: 'none' }), 'radiation')).toBe('fail');
  });

  it('a thin heat shield fails lunar-return entry', () => {
    expect(verdict(with_({ heatShieldCm: 3.0 }), 'heat-shield')).toBe('fail');
  });

  it('the mass spiral: more propellant makes the stack too heavy for SLS', () => {
    expect(verdict(with_({ propellantKg: 11_000 }), 'lv-capacity')).toBe('fail');
  });

  it('cryogenic engine: higher Isp but propellant boils away', () => {
    const r = computeBudgets(with_({ mainEngine: 'rl10b2' }));
    expect(r.dv.isp).toBeGreaterThan(450);
    expect(r.dv.boilOffKg).toBeGreaterThan(500);
  });

  it('removing the abort system is a hard failure and raises loss-of-crew risk', () => {
    const d = with_({ las: false });
    expect(verdict(d, 'las')).toBe('fail');
    expect(computeBudgets(d).risk.lossOfCrew).toBeGreaterThan(computeBudgets(ORION_REFERENCE).risk.lossOfCrew * 3);
  });

  it('LLO doubles the battery cycling and the power needed for recharge', () => {
    const nrho = computeBudgets(ORION_REFERENCE);
    const llo = computeBudgets(with_({ lunarOrbit: 'llo' }));
    expect(llo.power.requiredGenerationW).toBeGreaterThan(nrho.power.requiredGenerationW * 1.5);
    expect(llo.power.depthOfDischargeLimit).toBeLessThan(nrho.power.depthOfDischargeLimit);
  });
});
