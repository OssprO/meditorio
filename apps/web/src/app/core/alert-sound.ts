/**
 * The in-app alert: a short vibration and two soft beeps. Both are best effort: browsers may
 * refuse them without a recent tap, and some devices have neither.
 */
export function ringDoseAlert(): void {
  try {
    globalThis.navigator?.vibrate?.([300, 150, 300]);
  } catch {
    // No vibration.
  }
  try {
    const AudioContextClass = globalThis.AudioContext as typeof AudioContext | undefined;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    [0, 0.35].forEach((offset) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, context.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + offset + 0.25);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + offset);
      oscillator.stop(context.currentTime + offset + 0.3);
    });
    setTimeout(() => void context.close(), 1000);
  } catch {
    // No sound.
  }
}
