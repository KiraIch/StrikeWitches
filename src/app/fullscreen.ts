/** Phone browsers keep their bars unless the page is fullscreen or was added to the home screen. */

/** Must run inside a tap. iPhone Safari has no element fullscreen, so this does nothing there. */
export function enterFullscreen(): void {
  if (!window.matchMedia('(pointer: coarse)').matches || document.fullscreenElement) return;
  const request = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
  request
    ?.then(() => {
      // Not in every lib.dom version, and not in every browser.
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      return orientation.lock?.('landscape');
    })
    .catch((error: unknown) => console.warn('fullscreen or orientation lock refused', error));
}

/** Where only the home screen gives the whole display, the player has to be told. */
export function needsHomeScreenHint(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches &&
    !document.documentElement.requestFullscreen &&
    !window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  );
}
