// The 20 Swiggy Food tools, as a stub that follows Swiggy's documented names and parameters.
import { foodToolsA } from './food-tools-a.js';
import { foodToolsB } from './food-tools-b.js';

export { approveUpi } from './food-tools-b.js';
export const foodTools = [...foodToolsA, ...foodToolsB].sort((a, b) => a.name.localeCompare(b.name));
