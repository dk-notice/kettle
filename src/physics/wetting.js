// The contact angle at a wall, as the geometric wetting condition sets it (Ding & Spelt 2007,
// Phys. Rev. E 75, 046708; brought to the pseudopotential model by Li, Yu & Luo 2019, Phys. Rev.
// E 100, 053313, and Qin et al. 2021, Transp. Porous Media 140, 395, Sec. 3.1).
//
// The interface meets the wall at angle θ, measured through the liquid, when the density's
// gradient makes the angle θ with the wall's normal. Through the wall, then, the density changes
// by cot θ times its gradient along the wall: a solid cell is given the density of the fluid next
// to it plus that change, and the force on the fluid sees a wall at θ. Below 90° the liquid
// spreads (the wall looks denser than the fluid next to it), above 90° it beads up.

import { coexistence } from "./maxwell.js";
import { psi } from "./pseudopotential.js";

/**
 * cot θ for a contact angle in degrees: what a wall's density gains through the wall per unit of
 * its gradient along the wall. Exactly 0 at 90°, so a neutral wall is exactly the mirror of the
 * fluid next to it.
 * @param {number} degrees between 0 and 180, exclusive
 * @returns {number}
 */
export function wettingSlope(degrees) {
  if (!(degrees > 0 && degrees < 180)) throw new Error("a contact angle lies between 0° and 180°");
  return degrees === 90 ? 0 : 1 / Math.tan(degrees * Math.PI / 180);
}

/**
 * The range a wall's pseudopotential is kept in: psi of the vapor and of the liquid at
 * coexistence (Maxwell construction). Qin et al. 2021 (after their Eq. 5) keep the wall density
 * between the two densities; psi rises with density between them, so the same holds for psi.
 * @param {import("./pseudopotential.js").Phase} phase
 * @returns {{ psiVapor: number, psiLiquid: number }}
 */
export function wallPsiRange(phase) {
  const { rhoL, rhoV } = coexistence(phase.temperature, phase.fluid);
  return { psiVapor: psi(rhoV, phase), psiLiquid: psi(rhoL, phase) };
}
