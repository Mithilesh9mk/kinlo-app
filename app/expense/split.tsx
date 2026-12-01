import { Redirect } from 'expo-router';

// The Split step is now a sheet on the single Add expense screen. Kept so stale
// links never land on a dead route.
export default function ExpenseSplitRedirect() {
  return <Redirect href="/expense/amount" />;
}
