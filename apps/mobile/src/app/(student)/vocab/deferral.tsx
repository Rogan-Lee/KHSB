import { useRef, useState } from 'react';

import { Columns, ErrorState, Screen, TABLET_WIDE, toast, useResponsive } from '@/design';
import { NetworkSkeleton } from '@/features/student-life/network-sections';
import { SubmitBlock } from '@/features/student-life/ui';
import {
  DEFERRAL_NOTE,
  DeferralForm,
  DeferralHistory,
  deferralInputError,
  emptyDeferral,
} from '@/features/student-vocab/deferral-sections';
import {
  requestVocabDeferral,
  STUDENT_VOCAB_DEFERRALS_PATH,
  type VocabDeferral,
  type VocabDeferralInput,
} from '@/lib/api/student-learning';
import { useMobileQuery } from '@/lib/mobile-api';

// 영단어 시험 연기 신청 — 네트워크 사용 신청과 같은 구성(폼 → 신청 내역 → 하단 신청 버튼).
// 선생님이 승인하면 그날부터 이후 시험 일정이 하루씩 밀린다. 태블릿: 왼쪽 폼 | 오른쪽 내역.

export default function StudentVocabDeferralScreen() {
  const { isTablet } = useResponsive();
  const { data, error, isRefreshing, refresh, retry } = useMobileQuery<VocabDeferral[]>(STUDENT_VOCAB_DEFERRALS_PATH);
  const [form, setForm] = useState<VocabDeferralInput>(emptyDeferral);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const submit = async () => {
    if (busy.current) return;
    const invalid = deferralInputError(form);
    if (invalid) return toast(invalid, 'error');
    busy.current = true;
    setPending(true);
    try {
      await requestVocabDeferral({ ...form, reason: form.reason.trim() });
      toast('연기 신청이 접수되었어요', 'success');
      setForm(emptyDeferral());
      void refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : '신청에 실패했어요', 'error');
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const submitBlock = data ? (
    <SubmitBlock note={DEFERRAL_NOTE} label="연기 신청하기" loading={pending} onPress={() => void submit()} />
  ) : null;

  return (
    <Screen
      kind="push"
      title="시험 연기 신청"
      backFallback="/(student)/vocab"
      maxWidth={isTablet ? TABLET_WIDE : undefined}
      refreshing={isRefreshing}
      onRefresh={data ? () => void refresh() : undefined}
      footer={!isTablet ? submitBlock : undefined}>
      {!data ? (
        error ? (
          <ErrorState message={error} onRetry={() => void retry()} />
        ) : (
          <NetworkSkeleton tablet={isTablet} />
        )
      ) : (
        <Columns
          left={
            <>
              <DeferralForm value={form} onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} disabled={pending} />
              {isTablet && submitBlock}
            </>
          }
          right={<DeferralHistory items={data} />}
        />
      )}
    </Screen>
  );
}
