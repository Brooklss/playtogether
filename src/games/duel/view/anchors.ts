/**
 * Points on a hero's body that effects start from. `FighterModel` implements
 * this; the stage and effects code only depends on this interface.
 */
import type * as THREE from 'three';

export type AnchorName =
  | 'eyes'       // between the eyes, for beams
  | 'head'
  | 'chest'
  | 'back'       // between the shoulder blades (rocket pack)
  | 'handL' | 'handR'
  | 'footL' | 'footR'
  | 'weaponTip'   // spear point, dagger tip or head of the vane; the right hand when unarmed
  | 'weaponButt'; // the other end of the vane; the right hand for everyone else

export interface HasAnchors {
  /** World position of an anchor as drawn this frame, written into `out`. */
  anchor(name: AnchorName, out: THREE.Vector3): THREE.Vector3;
}
