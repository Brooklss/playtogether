/** Drawn cover, shown until (or instead of) the picture in public/hero. */
import { ICONS } from './faces';

const at = (icon: string, x: number, y: number, size: number) => icon.replace('<svg', `<svg x="${x}" y="${y}" width="${size}" height="${size}"`);
export const ROOTLIGHT_ART = `<svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><rect width="800" height="450" fill="#a9b57f"/><circle cx="560" cy="130" r="86" fill="#c3cb97"/><circle cx="560" cy="130" r="58" fill="#f2efd2"/><path d="M0 116h800M250 0v340M690 0v340" stroke="#5f8a6c" stroke-width="16" fill="none"/><path d="M0 300q60-46 130-20 70-44 150-8 90-40 170 4 80-46 170-6 90-30 180 10v90H0z" fill="#5b6a42"/><path d="M0 352h800v98H0z" fill="#4a3a52"/><path d="M0 346h800v22H0z" fill="#e6d68f"/><path d="M0 346h800" stroke="#2b1a33" stroke-width="5"/>${at(ICONS[0], 210, 176, 178)}${at(ICONS[1], 420, 172, 182)}</svg>`;
