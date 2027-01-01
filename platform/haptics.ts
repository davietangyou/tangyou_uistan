/**
 * Lightweight haptic feedback adapter.
 * Web builds use the default no-op adapter (zero runtime cost); iOS Capacitor
 * registers the native UIKit TangyouHaptics plugin in nativeBootstrap.ts.
 */
export type HapticImpactStyle = 'light' | 'medium';
export type HapticNotificationType = 'success' | 'warning' | 'error';

export interface HapticsAdapter {
  selection(): void;
  impact(style?: HapticImpactStyle): void;
  notification(type?: HapticNotificationType): void;
}

const noopHaptics: HapticsAdapter = {
  selection() {},
  impact() {},
  notification() {},
};

let activeAdapter: HapticsAdapter = noopHaptics;

export function registerHapticsAdapter(adapter: HapticsAdapter): void {
  activeAdapter = adapter;
}

export function hapticSelection(): void {
  try {
    activeAdapter.selection();
  } catch {
    // Non-fatal: never block UI interactions on haptic bridge errors.
  }
}

export function hapticImpact(style: HapticImpactStyle = 'light'): void {
  try {
    activeAdapter.impact(style);
  } catch {
    // Non-fatal
  }
}

export function hapticNotification(type: HapticNotificationType = 'success'): void {
  try {
    activeAdapter.notification(type);
  } catch {
    // Non-fatal
  }
}
