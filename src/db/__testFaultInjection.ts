/**
 * Internal test-only fault injection helper.
 * Never imported by app/UI or backup production modules; strictly gated on Vitest runtime.
 */
export type SimulatedFault =
  | 'sale_quota_error'
  | 'sale_failure_between_writes'
  | 'product_write_quota_error'
  | 'product_write_error'
  | 'restore_write_error';

let nextSimulatedFault: SimulatedFault | null = null;

function isVitestRuntime(): boolean {
  return typeof process !== 'undefined' && Boolean(process.env?.VITEST);
}

export function setNextSimulatedFault(fault: SimulatedFault | null): void {
  if (!isVitestRuntime()) {
    nextSimulatedFault = null;
    return;
  }
  nextSimulatedFault = fault;
}

export function consumeSimulatedFault(expected: SimulatedFault): boolean {
  if (!isVitestRuntime()) {
    return false;
  }
  if (nextSimulatedFault === expected) {
    nextSimulatedFault = null;
    return true;
  }
  return false;
}
