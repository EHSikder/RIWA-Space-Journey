import { G0 } from '../core/constants';

/** Rocket equation helpers. See docs/01 section 3.1. */

export const exhaustVelocity = (isp: number): number => isp * G0;

/** Δv (m/s) from Isp (s) and initial / final mass. */
export const deltaV = (isp: number, m0: number, mf: number): number => isp * G0 * Math.log(m0 / mf);

/** Propellant mass needed to give a vehicle of initial mass m0 a velocity change dv. */
export const propellantForDeltaV = (isp: number, m0: number, dv: number): number =>
  m0 * (1 - Math.exp(-dv / (isp * G0)));

export const massFlow = (thrust: number, isp: number): number => thrust / (isp * G0);

export const burnTime = (thrust: number, isp: number, propellant: number): number =>
  propellant / massFlow(thrust, isp);
