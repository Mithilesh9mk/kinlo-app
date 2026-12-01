import { Redirect } from 'expo-router';

// The Who step now lives on the single Add expense screen. Kept so stale links,
// drafts and notifications never land on a dead route.
export default function ExpenseDetailsRedirect() {
  return <Redirect href="/expense/amount" />;
}
