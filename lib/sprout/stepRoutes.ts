/** Where each starter step and the "Log" button take the user. */
import type { Href } from 'expo-router';
import type { StarterStepId } from './habits';

export const LOG_EXPENSE_ROUTE: Href = '/expense/amount';

export const STEP_ROUTES: Record<StarterStepId, Href> = {
  expense: LOG_EXPENSE_ROUTE,
  friend: '/friends',
  // finance/index handles ?action=scan by opening the screenshot picker.
  scan: { pathname: '/finance', params: { action: 'scan' } },
  circle: '/group/create',
};

/** Short button label per step. */
export const STEP_BUTTONS: Record<StarterStepId, string> = {
  expense: 'Log one',
  friend: 'Add',
  scan: 'Scan',
  circle: 'Start',
};
