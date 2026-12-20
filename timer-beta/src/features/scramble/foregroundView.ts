// Only transient request presentation lives here. The puzzle renderer still owns
// structured text, preview, navigation and layout.
export function createForegroundView(el: HTMLElement, renderCurrent: () => void) {
  const loading = () => el.classList.contains('loading');
  return {
    loading,
    showLoading(label: string) {
      delete el.dataset.scrambleLayout;
      el.textContent = label;
      el.classList.add('loading');
    },
    restoreText() {
      if (!loading() && !el.querySelector('button')) return;
      renderCurrent();
      el.classList.remove('loading');
    },
    showRetry(retry: () => void) {
      delete el.dataset.scrambleLayout;
      el.classList.remove('loading');
      el.textContent = 'Scrambler unavailable. Check your connection or apply any update. ';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-primary';
      button.textContent = 'Retry';
      const click = (event: Event) => {
        event.stopPropagation();
        retry();
      };
      button.addEventListener('click', click);
      el.append(button);
      return () => {
        button.disabled = true;
        button.removeEventListener('click', click);
      };
    },
  };
}
