/**
 * The cars players can pick. Plain data (no 3D code), so the menu can list
 * them without loading the game. `view/cars.ts` turns a style into a model.
 */
export interface CarStyle {
  name: string;
  /** One line for the picker. */
  blurb: string;
  body: 'coupe' | 'rally';
  /** 0 plain, 1 twin centre stripes, 2 two-tone sides, 3 stock-car sweep with race numbers. */
  livery: 0 | 1 | 2 | 3;
  kit: 'none' | 'gt' | 'rally' | 'stock';
  rim: string;
  /** How metallic the paint looks. */
  flake: number;
  /** Shown as "new" in the picker. */
  fresh?: boolean;
}

export const CAR_STYLES: CarStyle[] = [
  { name: 'Vento', blurb: 'Open-top sports car', body: 'coupe', livery: 0, kit: 'none', rim: '#b9bcc4', flake: 1 },
  { name: 'Kaido', blurb: 'Rally saloon', body: 'rally', livery: 0, kit: 'none', rim: '#8a6a34', flake: 0.8 },
  { name: 'Vento GT', blurb: 'Striped, with a carbon wing', body: 'coupe', livery: 1, kit: 'gt', rim: '#17181b', flake: 0.55 },
  { name: 'Kaido RS', blurb: 'Two-tone, lamp pod and mud flaps', body: 'rally', livery: 2, kit: 'rally', rim: '#d9dadd', flake: 0.6 },
  { name: 'Ricochet', blurb: 'Oval stock car, number 27', body: 'rally', livery: 3, kit: 'stock', rim: '#c9ccd2', flake: 0.3, fresh: true },
];

/** The picker's first entry: the game hands out a car by grid slot. */
export const AUTO_CAR = -1;

/** The style a slot drives: the player's pick, or one by grid position. */
export function styleFor(pick: number | undefined, index: number): number {
  const n = CAR_STYLES.length;
  return typeof pick === 'number' && pick >= 0 && pick < n ? Math.floor(pick) : ((index % n) + n) % n;
}
