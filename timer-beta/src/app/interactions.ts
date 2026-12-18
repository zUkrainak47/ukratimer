// The engine owns transitions. Unknown states keep application controls locked.
export function allowsAppInteraction(state: string): boolean {
  return state === 'idle' || state === 'stopped';
}

export function createInteractionPolicy(readState: () => string) {
  let revision = 0;
  const allowed = () => allowsAppInteraction(readState());
  return {
    allowed,
    // A delayed UI action also expires if a whole hold or solve passes during the await.
    capture() {
      const owner = revision;
      return () => owner === revision && allowed();
    },
    invalidate() {
      revision++;
    },
  };
}
