import type { ScrambleType } from '../../domain/scrambles.ts';

export interface SelectionPorts {
  captureInteraction(): () => boolean;
  apply(type: ScrambleType): Promise<boolean>;
  reload(): Promise<void>;
}

interface Presentation {
  close(): void;
  // Only coarse main options with subsets stay open across the draw.
  subset?: {
    show(): void;
    position(): void;
  };
}

export function createPuzzleSelection(ports: SelectionPorts) {
  let revision = 0;
  return {
    invalidate() {
      revision++;
    },
    async choose(type: ScrambleType, { close, subset }: Presentation) {
      const current = ports.captureInteraction();
      const request = ++revision;
      const changed = await ports.apply(type);
      if (!current()) return;

      // Dismissal expires presentation only. A committed puzzle still needs its draw.
      if (request === revision) {
        if (subset) {
          subset.show();
          subset.position();
        } else close();
      }
      if (!changed) return;
      await ports.reload();
      if (request === revision && current()) subset?.position();
    },
  };
}
