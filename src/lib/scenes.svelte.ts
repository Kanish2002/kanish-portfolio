import { look } from './content';

/** Shared by everything that moves. `paused`: the visitor stopped it all. `flat`: this device cannot draw 3D. */
export const scenes = $state({ paused: false, flat: false });

/** Every number is a different land. With the switch off, it is always the same one. */
export const anyLand = () => (look.newLand ? Math.floor(Math.random() * 1e6) : 33);
