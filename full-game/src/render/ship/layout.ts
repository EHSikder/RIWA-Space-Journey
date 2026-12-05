import { CAPSULES, ENGINES, PROPELLANTS, SERVICE_MODULE_DIAMETER } from '../../sim/design/catalog';
import type { Design } from '../../sim/design/design';

/**
 * Real-scale geometry of the stack (metres, y up, engine exit at the bottom) derived from the design,
 * so the 3D model shows the engineering: tank volume sets the service-module length, array area the
 * wing length, and so on.
 */
export interface ShipLayout {
  capsule: { baseRadius: number; topRadius: number; height: number; halfAngleDeg: number };
  shieldThickness: number;
  adapterHeight: number;
  sm: { radius: number; length: number; tankVolumeM3: number };
  engine: { exitRadius: number; length: number; cryo: boolean };
  arrays: { wingLength: number; wingWidth: number };
  radiators: { bodyArea: number; bodyHeight: number; wingArea: number };
  hgaDiameter: number;
  relay: { dishDiameter: number; busSize: number; arrayArea: number };
  las: boolean;
  /** y of the service-module bottom, adapter top, capsule base, capsule top. */
  y: { smBottom: number; smTop: number; capsuleBase: number; capsuleTop: number; engineBottom: number };
  totalHeight: number;
  maxDiameter: number;
}

export function shipLayout(d: Design): ShipLayout {
  const capsule = CAPSULES[d.capsule];
  const engine = ENGINES[d.mainEngine];
  const prop = PROPELLANTS[engine.propellant];
  const smRadius = SERVICE_MODULE_DIAMETER / 2;

  const tankVolumeM3 = (d.propellantKg / prop.bulkDensity) * 1.05;
  // tanks fill ~55% of the module cross-section; 1.8 m of equipment bays regardless of tank size
  const smLength = 1.8 + tankVolumeM3 / (Math.PI * smRadius * smRadius * 0.55);

  const halfAngleDeg = d.capsule === 'orion' ? 32.5 : 33;
  const baseRadius = capsule.diameter / 2;
  const coneHeight = capsule.height * 0.82;
  const topRadius = Math.max(0.45, baseRadius - coneHeight * Math.tan((halfAngleDeg * Math.PI) / 180));

  const smBottom = 0;
  const smTop = smLength;
  const adapterHeight = 0.6;
  const shieldThickness = 0.12 + d.heatShieldCm / 100;
  const capsuleBase = smTop + adapterHeight + shieldThickness;
  const capsuleTop = capsuleBase + capsule.height;
  const engineLength = engine.lengthM * 0.85;

  const wingWidth = 1.92; // ESM panel width
  const bodyAreaMax = 2 * Math.PI * smRadius * smLength * 0.45;
  const bodyArea = Math.min(d.radiatorAreaM2, bodyAreaMax);

  const relayBus = 1.1 * Math.cbrt(Math.max(200, 180 + 2 * d.relayDishM ** 2 + d.relayPropellantKg) / 380);

  const lasHeight = d.las ? 7.5 : 0;
  return {
    capsule: { baseRadius, topRadius, height: capsule.height, halfAngleDeg },
    shieldThickness,
    adapterHeight,
    sm: { radius: smRadius, length: smLength, tankVolumeM3 },
    engine: { exitRadius: engine.nozzleExitM / 2, length: engineLength, cryo: engine.propellant === 'cryogenic' },
    arrays: { wingLength: d.arrayAreaM2 / 4 / wingWidth, wingWidth },
    radiators: { bodyArea, bodyHeight: smLength * 0.8, wingArea: d.radiatorAreaM2 - bodyArea },
    hgaDiameter: d.hgaDiameterM,
    relay: { dishDiameter: d.relayDishM, busSize: relayBus, arrayArea: d.relayArrayM2 },
    las: d.las,
    y: { smBottom, smTop, capsuleBase, capsuleTop, engineBottom: -engineLength },
    totalHeight: capsuleTop + engineLength + lasHeight,
    maxDiameter: Math.max(capsule.diameter, SERVICE_MODULE_DIAMETER),
  };
}
