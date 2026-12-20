import { env } from '../config/env.js';

let clockState = {
  fixedNowMs: null,
  setAtRealMs: null,
  label: null,
  targetWindowInstanceId: null,
};

export function isDemoModeEnabled() {
  if (process.env.DEMO_MODE !== undefined) {
    return String(process.env.DEMO_MODE).toLowerCase() === 'true';
  }
  return Boolean(env.demoMode);
}

/**
 * Returns the simulated demo clock if enabled and configured; otherwise real wall time.
 * Advances naturally from setAtRealMs so countdown pills tick live in UI!
 */
export function getNow() {
  if (isDemoModeEnabled() && clockState.fixedNowMs !== null && clockState.setAtRealMs !== null) {
    const elapsed = Math.max(0, Date.now() - clockState.setAtRealMs);
    return new Date(clockState.fixedNowMs + elapsed);
  }
  return new Date();
}

export function setDemoClock({ fixedNow, label = null, targetWindowInstanceId = null }) {
  const ms = fixedNow instanceof Date ? fixedNow.getTime() : new Date(fixedNow).getTime();
  if (!Number.isFinite(ms)) {
    throw new Error('Invalid demo clock timestamp');
  }
  clockState = {
    fixedNowMs: ms,
    setAtRealMs: Date.now(),
    label,
    targetWindowInstanceId: targetWindowInstanceId ? Number(targetWindowInstanceId) : null,
  };
  return getDemoClockState();
}

export function clearDemoClock() {
  clockState = {
    fixedNowMs: null,
    setAtRealMs: null,
    label: null,
    targetWindowInstanceId: null,
  };
  return getDemoClockState();
}

export function getDemoClockState() {
  const active = isDemoModeEnabled() && clockState.fixedNowMs !== null;
  return {
    active,
    nowIso: getNow().toISOString(),
    label: active ? clockState.label : null,
    targetWindowInstanceId: active ? clockState.targetWindowInstanceId : null,
  };
}
