import type { ScrambleType } from '../../domain/scrambles.ts';

interface ForegroundPorts {
  allowed(): boolean;
  battle(): 'local' | 'joining' | 'joined';
  showBattle(): void;
  selectedType(): ScrambleType;
  initializingSolver(type: ScrambleType): boolean;
  puzzleLabel(type: ScrambleType): string;
  generate(): Promise<string | null>;
  next(): Promise<string | null>;
  cancelPending(): void;

  closePuzzles(): void;
  loading(): boolean;
  hasScramble(): boolean;
  resetDisplay(): void;
  showLoading(label: string): void;
  showScramble(text: string): void;
  restoreText(): void;
  showRetry(retry: () => void): () => void;
}

type Purpose = 'draw' | 'next';
type Pending =
  | { kind: Purpose; type: ScrambleType; timer: ReturnType<typeof setTimeout> }
  | { kind: 'interrupted'; type: ScrambleType };

export function createForeground(ports: ForegroundPorts) {
  let revision = 0;
  let pending: Pending | undefined;
  let removeRetry: (() => void) | undefined;
  let disposed = false;

  // A detail retry can outlive an earlier draw finishing, but never a newer intent.
  function capture() {
    const owner = revision;
    return () => !disposed && owner === revision;
  }

  function discard() {
    revision++;
    if (pending && pending.kind !== 'interrupted') {
      clearTimeout(pending.timer);
      // Even Next can return from history without advancing the generator revision.
      ports.cancelPending();
    }
    pending = undefined;
    removeRetry?.();
    removeRetry = undefined;
  }

  const local = () => !disposed && ports.allowed() && ports.battle() === 'local';

  function offerRetry(type: ScrambleType) {
    const current = capture();
    removeRetry = ports.showRetry(() => {
      if (current() && local() && type === ports.selectedType()) void draw();
    });
  }

  async function acquire(kind: Purpose) {
    discard();
    const type = ports.selectedType();
    const label =
      kind === 'draw' && ports.initializingSolver(type)
        ? `Initializing ${ports.puzzleLabel(type)} solver...`
        : 'Generating...';
    const current = capture();
    const ownsDisplay = () => current() && local() && type === ports.selectedType();
    const timer = setTimeout(() => {
      if (ownsDisplay()) ports.showLoading(label);
    }, 120);
    pending = { kind, type, timer };
    try {
      const text = await (kind === 'draw' ? ports.generate() : ports.next());
      // The generator can independently invalidate publication (e.g. trainer selection).
      if (text !== null && ownsDisplay()) ports.showScramble(text);
    } catch (error) {
      if (!ownsDisplay()) return;
      console.error(
        kind === 'draw' ? 'Failed to load scramble:' : 'Failed to load next scramble:',
        error,
      );
      offerRetry(type);
    } finally {
      if (current()) {
        clearTimeout(timer);
        pending = undefined;
      }
    }
  }

  async function draw() {
    if (disposed) return;
    const battle = ports.battle();
    if (battle !== 'local') {
      discard();
      if (battle === 'joined') ports.showBattle();
      return;
    }
    if (ports.allowed()) await acquire('draw');
  }

  return {
    draw,
    capture,
    discard,
    // The engine has already installed an edit, history entry or retried solve.
    replace(text: string) {
      if (disposed) return;
      discard();
      ports.showScramble(text);
    },
    async reload() {
      if (!local()) return;
      ports.resetDisplay();
      await acquire('draw');
    },
    async next() {
      if (!local() || ports.loading()) return;
      ports.closePuzzles();
      await acquire('next');
    },
    interrupt() {
      if (!pending || pending.kind === 'interrupted') return;
      const { kind, type } = pending;
      discard();
      if (kind === 'draw') pending = { kind: 'interrupted', type };
      if (ports.hasScramble()) ports.restoreText();
      else if (kind === 'next') offerRetry(type);
    },
    release(outcome: 'cancelled' | 'completed') {
      if (pending?.kind !== 'interrupted') return;
      const { type } = pending;
      pending = undefined;
      // Only commitSolve advances a completed solve.
      if (outcome === 'cancelled' && local() && type === ports.selectedType()) void draw();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      discard();
    },
  };
}
