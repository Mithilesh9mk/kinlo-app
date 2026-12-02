import { useState, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useExpense, Participant } from '../context/ExpenseContext';
import { supabase } from '../lib/supabase';
import { loadLastUsedRecipients, RecentFriend } from '../lib/expenseLastUsed';
import { getRelatedUsers } from '../lib/friendFetcher';
import { getSessionUser } from '../lib/currentUser';

export interface RecentCircle {
  id: string;
  title: string;
}

const MAX_QUICK_FRIENDS = 6;

/**
 * Who the expense is shared with: pre-fill from a friend or circle the screen
 * was opened from, member loading with error + Retry, the quick-pick data for
 * the "Split with" row, and the selection actions that row uses.
 * Moved out of the old details.tsx.
 */
export function useExpenseParticipants({
  friendId,
  friendName,
  paramGroupId,
  isEdit,
}: {
  friendId: string;
  friendName: string;
  paramGroupId: string;
  isEdit: boolean;
}) {
  const { participants, setParticipants, setPayer, groupId, setGroupId } = useExpense();

  // A failed member fetch used to fall back to a list of just "You", which let
  // the expense go ahead as if the circle were empty. It now blocks Save and
  // offers Retry instead.
  const [membersError, setMembersError] = useState(false);
  const [membersLoading, setMembersLoading] = useState(false);

  // Bumped by every new selection so a slow member load from an earlier tap
  // cannot overwrite what was picked after it.
  const loadToken = useRef(0);

  // Titles of circles picked in this session, for the row label.
  const [circleTitles, setCircleTitles] = useState<Record<string, string>>({});

  const youAvatar = useRef<string | undefined>(undefined);
  useEffect(() => {
    AsyncStorage.getItem('onboarding_avatar').then(av => { if (av) youAvatar.current = av; }).catch(() => {});
  }, []);

  // Auto-populate participants when navigating from a group
  useEffect(() => {
    if (!paramGroupId || participants.length > 0) return;

    setGroupId(paramGroupId);
    loadParticipants();
  }, [paramGroupId]);

  const loadParticipants = async (targetGroupId: string = paramGroupId) => {
    const token = ++loadToken.current;
    const isStale = () => token !== loadToken.current;
    setMembersError(false);
    setMembersLoading(true);
    const youParticipant: Participant = {
      id: 'you',
      name: 'You',
      included: true,
      isYou: true,
    };

    // Fetch real members from DB
    try {
      const { data: authData } = await getSessionUser();
      const youId = authData?.user?.id;

      const { data, error } = await supabase
        .rpc('get_group_members', { target_group_id: targetGroupId });

      if (isStale()) return;
      if (error || !data) {
        setMembersError(true);
        return;
      }

      const members: Participant[] = data.map((row: any) => {
        const isYou = row.user_id === youId;
        return {
          id: row.user_id,
          name: row.full_name || 'Unknown',
          image: row.avatar_url,
          initials: row.full_name ? row.full_name.charAt(0) : '?',
          included: true,
          isYou: isYou
        };
      });

      // Ensure "You" is always first
      const youIndex = members.findIndex(m => m.isYou);
      if (youIndex > 0) {
        const you = members.splice(youIndex, 1)[0];
        members.unshift(you);
      } else if (youIndex === -1 && youId) {
        // If you are not in the group but you are adding the expense (edge case)
        members.unshift({ ...youParticipant, id: youId });
      }

      setParticipants(members.length > 0 ? members : [youParticipant]);
    } catch (err) {
      if (!isStale()) setMembersError(true);
    } finally {
      if (!isStale()) setMembersLoading(false);
    }
  };

  // A failed load leaves participants empty, so a non-empty list means the user
  // picked friends elsewhere instead; the stale error must not block Save.
  useEffect(() => {
    if (membersError && participants.length > 0) setMembersError(false);
  }, [participants, membersError]);

  // Save must not proceed while the circle's members are missing or loading.
  const membersBlocked = membersError || membersLoading;

  useEffect(() => {
    // Direct navigation from a friend detail screen pre-selects that friend
    if (friendId && participants.length === 0) {
      const name = friendName || 'Friend';
      const initials = name.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0, 2);

      // Add BOTH "You" and the friend so the split shows both shares
      const loadYouAndFriend = async () => {
        let youId = 'you';
        let youAvatarUri: string | undefined;
        try {
          const { data: authData } = await getSessionUser();
          if (authData?.user?.id) {
            youId = authData.user.id;
          }
          const storedAvatar = await AsyncStorage.getItem('onboarding_avatar');
          if (storedAvatar) youAvatarUri = storedAvatar;
        } catch (_) {}

        setParticipants([
          { id: youId, name: 'You', isYou: true, included: true, image: youAvatarUri },
          { id: friendId, name: name, initials: initials, included: true, isYou: false }
        ]);

        // Also set payer to "You" by default
        setPayer({ id: youId, name: 'You', isYou: true, image: youAvatarUri });
      };
      loadYouAndFriend();
    }
  }, [friendId, friendName]);

  // Quick picks for the "Split with" row: who the last new expense was shared
  // with first, then other live friends. Only on a blank home-style entry, and
  // validated against live data. Never applied automatically.
  const [recentFriends, setRecentFriends] = useState<RecentFriend[]>([]);
  const [recentCircles, setRecentCircles] = useState<RecentCircle[]>([]);
  const recentEligible = !isEdit && !friendId && !paramGroupId;

  useEffect(() => {
    if (!recentEligible) return;
    let cancelled = false;
    (async () => {
      try {
        const uid = (await getSessionUser()).data.user?.id;
        if (!uid) return;
        const last = await loadLastUsedRecipients(uid);
        const related = await getRelatedUsers(uid, 'id, full_name, avatar_url', true);
        if (cancelled) return;
        const byId = new Map<string, any>((related || []).filter((u: any) => u.id !== uid).map((u: any) => [u.id, u]));
        const toFriend = (u: any, fallbackName?: string): RecentFriend => {
          const name = u.full_name || fallbackName || 'Friend';
          return { id: u.id, name, image: u.avatar_url, initials: name.charAt(0) };
        };

        const friends: RecentFriend[] = [];
        if (last?.kind === 'friends') {
          for (const f of last.friends) {
            const u = byId.get(f.id);
            if (u) friends.push(toFriend(u, f.name));
          }
        }
        for (const u of byId.values()) {
          if (friends.length >= MAX_QUICK_FRIENDS) break;
          if (!friends.some(f => f.id === u.id)) friends.push(toFriend(u));
        }
        setRecentFriends(friends);

        if (last?.kind === 'group') {
          const { data: row } = await supabase.from('groups').select('id, title').eq('id', last.groupId).maybeSingle();
          if (!row || cancelled) return;
          setRecentCircles([{ id: last.groupId, title: row.title || 'Circle' }]);
        }
      } catch (_) {
        // Any failure just means fewer quick picks.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  /** Tap on a friend: toggles them in the split. Picking a friend clears a circle. */
  const toggleFriend = (friend: RecentFriend) => {
    loadToken.current++;
    setMembersLoading(false);
    setMembersError(false);

    const wasCircle = !!groupId;
    const currentFriends = wasCircle ? [] : participants.filter(p => !p.isYou);
    const exists = currentFriends.some(p => p.id === friend.id);
    const nextFriends: Participant[] = exists
      ? currentFriends.filter(p => p.id !== friend.id)
      : [...currentFriends, { ...friend, included: true }];

    if (wasCircle) setGroupId(undefined);
    if (nextFriends.length === 0) {
      setParticipants([]);
      return;
    }
    const you: Participant = (!wasCircle && participants.find(p => p.isYou))
      || { id: 'you', name: 'You', isYou: true, included: true, image: youAvatar.current };
    setParticipants([you, ...nextFriends]);
  };

  /** Tap on a circle: selects it and loads its members; tapping it again clears it. Picking a circle clears friends. */
  const selectCircle = (circle: RecentCircle) => {
    if (groupId === circle.id) {
      loadToken.current++;
      setMembersLoading(false);
      setMembersError(false);
      setGroupId(undefined);
      setParticipants([]);
      return;
    }
    setCircleTitles(prev => ({ ...prev, [circle.id]: circle.title }));
    setGroupId(circle.id);
    setParticipants([]);
    loadParticipants(circle.id);
  };

  return {
    membersError,
    membersLoading,
    membersBlocked,
    loadParticipants,
    recentFriends,
    recentCircles,
    circleTitles,
    toggleFriend,
    selectCircle,
  };
}

export type ExpenseParticipantsApi = ReturnType<typeof useExpenseParticipants>;
