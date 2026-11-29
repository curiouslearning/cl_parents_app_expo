// Child avatar registry. Avatars are bundled into assets/avatars with stable
// ids (a01, a02, …) so a stored avatar id always maps to the same image across
// releases. `id` is what we persist in AsyncStorage. The selectable set is
// curated to a 3x3 grid; unused images stay on disk but are omitted here.
//
// Each avatar also maps to a Rive animation file (assets/avatars/riv/) used
// for the single animated avatar on the home/profile screen. The selection
// grid keeps using the static PNGs for performance on low-end devices.

export interface Avatar {
  id: string;
  source: number; // require() module id (static PNG)
  riv: number; // require() module id (.riv animation)
  stateMachine: string; // state machine name inside the .riv (SM-<Artboard>)
}

export const AVATARS: Avatar[] = [
  { id: 'a01', source: require('../assets/avatars/avatar-01.png'), riv: require('../assets/avatars/riv/dog.riv'), stateMachine: 'SM-Dog' },
  { id: 'a02', source: require('../assets/avatars/avatar-02.png'), riv: require('../assets/avatars/riv/frog.riv'), stateMachine: 'SM-Frog' },
  { id: 'a03', source: require('../assets/avatars/avatar-03.png'), riv: require('../assets/avatars/riv/cat.riv'), stateMachine: 'SM-Cat' },
  { id: 'a04', source: require('../assets/avatars/avatar-04.png'), riv: require('../assets/avatars/riv/cat_hijab.riv'), stateMachine: 'SM-Cat_Hijab' },
  { id: 'a08', source: require('../assets/avatars/avatar-08.png'), riv: require('../assets/avatars/riv/rabbit.riv'), stateMachine: 'SM-Rabbit' },
  { id: 'a09', source: require('../assets/avatars/avatar-09.png'), riv: require('../assets/avatars/riv/panda.riv'), stateMachine: 'SM-Panda' },
  { id: 'a10', source: require('../assets/avatars/avatar-10.png'), riv: require('../assets/avatars/riv/bird.riv'), stateMachine: 'SM-Bird' },
  { id: 'a11', source: require('../assets/avatars/avatar-11.png'), riv: require('../assets/avatars/riv/panda_hijab.riv'), stateMachine: 'SM-Panda_Hijab' },
  { id: 'a12', source: require('../assets/avatars/avatar-12.png'), riv: require('../assets/avatars/riv/ninja.riv'), stateMachine: 'SM-Ninja' },
];

export function getAvatarSource(id: string | null | undefined): number | null {
  if (!id) return null;
  const found = AVATARS.find((a) => a.id === id);
  return found ? found.source : null;
}

export function getAvatarRiv(id: string | null | undefined): number | null {
  if (!id) return null;
  const found = AVATARS.find((a) => a.id === id);
  return found ? found.riv : null;
}

export function getAvatarStateMachine(id: string | null | undefined): string | null {
  if (!id) return null;
  const found = AVATARS.find((a) => a.id === id);
  return found ? found.stateMachine : null;
}
