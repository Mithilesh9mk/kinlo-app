import React, { useCallback, useEffect } from 'react';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { SproutHero } from './SproutHero';
import { useSprout } from '../../lib/sprout/useSprout';
import { useSproutTalk } from '../../lib/sprout/useSproutTalk';
import { refreshMySprout } from '../../lib/sprout/friends';
import { STARTER_MAX_LEVEL, milestoneLine } from '../../lib/sprout/habits';
import { LOG_EXPENSE_ROUTE, STEP_BUTTONS, STEP_ROUTES } from '../../lib/sprout/stepRoutes';

type Props = {
  /** Extra classes for the outer card (e.g. spacing); only applied when visible. */
  className?: string;
};

/**
 * Home hero for the user's Sprout. Self-contained: renders nothing while
 * first loading or when Show Sprout is off (bubble and +N hide with it).
 * Tapping Sprout makes it react; tapping the card opens the Sprout screen.
 * Copy never mentions money owed.
 */
export function SproutHomeCard({ className = '' }: Props) {
  const router = useRouter();
  // Tabs stay mounted, so Sprout's endless idle loops would keep running here
  // while another tab is open. Pause them whenever Home is not focused.
  const isFocused = useIsFocused();
  const {
    stage, level, levelName, mood, points, blossoms, growth, fraction, toNext, tickKey,
    hidden, markSeen, refresh, loading, userId, counts, wilt, streakDays, justRevived, era, bigMoment,
    milestone, nudge, starter,
  } = useSprout();

  const talk = useSproutTalk({
    userId,
    points,
    level,
    toNext: { remaining: toNext.remaining, nextName: toNext.nextName },
    counts,
    hidden,
    loading,
    mood,
    justRevived,
  });

  // Streak milestone (3, 7, 14, 30 ... days): one special line, once.
  const { sayText } = talk;
  useEffect(() => {
    if (milestone != null) sayText(milestoneLine(milestone), 8000);
  }, [milestone, sayText]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          await refresh();
          if (active) await refreshMySprout();
        } catch {
          /* cosmetic; ignore */
        }
      })();
      return () => {
        active = false;
      };
    }, [refresh]),
  );

  if (loading || hidden) return null;

  const animating = mood === 'celebrate' || mood === 'growing';

  // One next thing to do: the first unfinished starter step for new users,
  // then today's nudge. Never about money.
  // Starter steps only while Sprout is young, so a skipped step never nags forever.
  const step = level < STARTER_MAX_LEVEL ? starter.find((s) => !s.done) : undefined;
  const action = step
    ? {
        text: `Next step: ${step.label} (+${step.points} growth)`,
        button: STEP_BUTTONS[step.id],
        onPress: () => router.push(STEP_ROUTES[step.id]),
      }
    : {
        text: nudge.text,
        button: nudge.showAction ? 'Log one' : undefined,
        onPress: nudge.showAction ? () => router.push(LOG_EXPENSE_ROUTE) : undefined,
      };

  return (
    <SproutHero
      className={className}
      stage={stage}
      mood={mood}
      blossoms={blossoms}
      growth={growth}
      tickKey={tickKey}
      levelName={levelName}
      points={points}
      toNext={{ remaining: toNext.remaining, nextName: toNext.nextName }}
      fraction={fraction}
      line={talk.line}
      pop={talk.pop}
      onTap={talk.onTap}
      onDismissLine={talk.dismiss}
      onPopDone={talk.clearPop}
      onOpen={() => router.push('/sprout')}
      onAnimationEnd={animating ? markSeen : undefined}
      wilt={wilt}
      era={era}
      bigMoment={bigMoment}
      paused={!isFocused}
      streakDays={streakDays}
      action={action}
    />
  );
}

export default SproutHomeCard;
