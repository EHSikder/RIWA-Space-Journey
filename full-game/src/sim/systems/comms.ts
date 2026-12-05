/**
 * The link to Earth in flight: the design budget's link equation at the real range to the DSN station in
 * view, on the high-gain antenna when it can point and the low-gain omni otherwise; no station in view
 * (behind the Moon, or between passes on a commercial network) is a blackout. One-way light time for
 * the voice loop.
 */
import { C_LIGHT } from '../core/constants';
import { BANDS, GROUND_NETWORKS, type BandId } from '../design/catalog';
import { BOLTZMANN_DB, dB, dishGainDbi, pathLossDb, rateFromCn0, REQUIRED_EBN0_DB } from '../design/budgets';
import type { Design } from '../design/design';

/** Low-gain omni antenna gain (dBi) and the command link's required rate (bit/s). */
export const LGA_GAIN_DBI = 0;
export const MIN_VOICE_BPS = 32_000;

export interface LinkSpec {
  band: BandId;
  txW: number;
  hgaM: number;
  gt: number;
}

export function linkSpec(d: Design): LinkSpec {
  return { band: d.band, txW: d.txPowerW, hgaM: d.hgaDiameterM, gt: GROUND_NETWORKS[d.groundNetwork].gt[d.band] };
}

export interface LinkState {
  /** Downlink rate (Mbit/s; 0 in a blackout). */
  mbps: number;
  /** Margin over the rate needed for voice (dB). */
  marginDb: number;
  antenna: 'hga' | 'lga' | 'none';
  /** One-way light time (s). */
  lightTime: number;
  blackout: boolean;
}

/**
 * The link now. `range` to the station in view (null = none), `hgaOk` false when the antenna cannot
 * point (attitude, gimbal failure), `txOn` false when the transmitter is shed; `txLossDb` a degraded amplifier.
 */
export function linkNow(spec: LinkSpec, range: number | null, hgaOk: boolean, txOn: boolean, txLossDb = 0): LinkState {
  if (range === null || !txOn) return { mbps: 0, marginDb: -Infinity, antenna: 'none', lightTime: range ? range / C_LIGHT : 0, blackout: true };
  const band = BANDS[spec.band];
  const gain = hgaOk ? dishGainDbi(spec.hgaM, band.freqHz) : LGA_GAIN_DBI;
  const cn0 = dB(spec.txW) - txLossDb + gain - 2 - (spec.band === 'Ka' ? 1 : 0) - pathLossDb(range, band.freqHz) - band.atmLossDb + spec.gt + BOLTZMANN_DB;
  const mbps = Math.min(rateFromCn0(cn0) / 1e6, band.capMbps);
  return {
    mbps,
    marginDb: cn0 - REQUIRED_EBN0_DB - dB(MIN_VOICE_BPS),
    antenna: hgaOk ? 'hga' : 'lga',
    lightTime: range / C_LIGHT,
    blackout: false,
  };
}
