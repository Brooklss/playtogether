/**
 * Is this device played by touching its screen? A television says it is (its browser
 * calls itself Android, with a coarse pointer), but nobody reaches it from the sofa:
 * the app for televisions and the /tv page never show on-screen buttons.
 */
import { lanInfo } from '../net/lanTransport';

export function touchScreen(): boolean {
  if (lanInfo()?.tv || new URLSearchParams(location.search).has('tv')) return false;
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);
}
