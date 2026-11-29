import { Users } from 'lucide-react-native';
import { useRef, useState } from 'react';

import { EmptyState, ErrorState, Screen, Stack, toast } from '@/design';
import { useChildQuery } from '@/features/parent/child-query';
import { NetworkSkeleton } from '@/features/student-life/network-sections';
import { SubmitBlock } from '@/features/student-life/ui';
import {
  DEFERRAL_NOTE,
  DeferralForm,
  DeferralHistory,
  deferralInputError,
  emptyDeferral,
} from '@/features/student-vocab/deferral-sections';
import { parentServicePaths, requestParentVocabDeferral } from '@/lib/api/parent-services';
import type { VocabDeferral, VocabDeferralInput } from '@/lib/api/student-learning';
import { ChildChips, useParentChild } from '@/lib/parent-child';
import { useResponsive } from '@/lib/responsive';

/**
 * 학부모 영단어 시험 연기 신청 — 학생 앱 신청과 같은 폼. 선생님이 승인하면 자녀 시험 일정이 하루씩 밀린다.
 * 진도 대상이 아닌 자녀면 서버가 "영단어 진도 대상이 아니에요"로 막는다.
 */
export default function ParentVocabDeferralScreen() {
  const { selected } = useParentChild();
  const { isTablet } = useResponsive();
  const childId = selected?.id ?? null;
  const q = useChildQuery<VocabDeferral[]>(childId ? parentServicePaths.vocabDeferrals(childId) : null, childId);
  const [form, setForm] = useState<VocabDeferralInput>(emptyDeferral);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const submit = async () => {
    if (busy.current || !childId) return;
    const invalid = deferralInputError(form);
    if (invalid) return toast(invalid, 'error');
    busy.current = true;
    setPending(true);
    try {
      await requestParentVocabDeferral(childId, { ...form, reason: form.reason.trim() });
      toast('연기 신청이 접수되었어요', 'success');
      setForm(emptyDeferral());
      void q.refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : '신청에 실패했어요', 'error');
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const ready = !!childId && !!q.data && !q.isLoading;

  let body;
  if (!selected || !childId) {
    body = <EmptyState icon={Users} title="연결된 자녀가 없어요" description="자녀를 먼저 연결해 주세요." />;
  } else if (!ready) {
    body = q.error ? <ErrorState message={q.error} onRetry={q.retry} /> : <NetworkSkeleton tablet={false} />;
  } else {
    body = (
      <>
        <DeferralForm value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} disabled={pending} />
        {isTablet && (
          <SubmitBlock note={DEFERRAL_NOTE} label="연기 신청하기" loading={pending} onPress={() => void submit()} />
        )}
        <DeferralHistory items={q.data ?? []} />
      </>
    );
  }

  return (
    <Screen
      kind="push"
      title="영단어 시험 연기"
      backFallback="/(parent)/(tabs)/menu"
      refreshing={q.isRefreshing}
      onRefresh={childId ? () => void q.refresh() : undefined}
      maxWidth={isTablet ? 640 : undefined}
      footer={
        ready && !isTablet ? (
          <SubmitBlock note={DEFERRAL_NOTE} label="연기 신청하기" loading={pending} onPress={() => void submit()} />
        ) : undefined
      }>
      <Stack>
        <ChildChips />
        {body}
      </Stack>
    </Screen>
  );
}
