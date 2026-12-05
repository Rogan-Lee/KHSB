import { ClipboardCheck, Users } from 'lucide-react-native';
import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  color,
  Divider,
  EmptyState,
  ErrorState,
  radius,
  Screen,
  Section,
  Skeleton,
  space,
  Stack,
  Text,
} from '@/design';
import { useChildQuery } from '@/features/parent/child-query';
import { GuidanceCompose } from '@/features/parent/guidance-compose';
import { GuidanceItem } from '@/features/parent/guidance-item';
import { parentServicePaths, type ParentInquiriesResponse } from '@/lib/api/parent-services';
import { refreshBadges } from '@/lib/badges';
import { ChildChips, useParentChild } from '@/lib/parent-child';
import { useResponsive } from '@/lib/responsive';

/**
 * 지도 요청 — 자녀를 어떻게 지도해 주면 좋을지 남기면 운영진이 학생 지시로 바꿔 전달한다
 * (학생에게는 학부모가 요청했다는 것이 보이지 않는다). 아래에서 요청마다 전달한 문장 · 학생이 확인한 시각 ·
 * 이후 경과를 본다. 원장님께 문의와 같은 API 를 kind=GUIDE 로 쓴다.
 */
export default function ParentGuidanceScreen() {
  const { selected } = useParentChild();
  const { isTablet } = useResponsive();
  const childId = selected?.id ?? null;
  const q = useChildQuery<ParentInquiriesResponse>(childId ? parentServicePaths.guidance(childId) : null, childId);
  // 구버전 서버는 kind=GUIDE 를 모르고 문의까지 다 준다 — 지도 요청만 남긴다
  const items = q.data?.items.filter((it) => it.kind === 'GUIDE');

  let body;
  if (!selected || !childId) {
    body = <EmptyState icon={Users} title="연결된 자녀가 없어요" description="자녀를 먼저 연결해 주세요." />;
  } else {
    body = (
      <>
        <GuidanceCompose
          // 자녀를 바꾸면 쓰던 글을 비운다 (다른 자녀 앞으로 잘못 보내지 않게)
          key={childId}
          studentId={childId}
          studentName={selected.name}
          onSent={() => {
            refreshBadges();
            void q.refresh();
          }}
        />
        {!items || q.isLoading ? (
          q.error ? (
            <ErrorState message={q.error} onRetry={q.retry} />
          ) : (
            <ListSkeleton />
          )
        ) : (
          <Section
            flush
            title={
              <Text variant="t6-bold">
                보낸 지도 요청{' '}
                {items.length > 0 && (
                  <Text variant="t6-bold" color="neutralSubtle" tabular>
                    {items.length}
                  </Text>
                )}
              </Text>
            }>
            {items.length === 0 ? (
              <EmptyState
                icon={ClipboardCheck}
                title="아직 보낸 지도 요청이 없어요"
                description="요청을 보내면 전달한 문장과 학생이 확인했는지를 여기에서 볼 수 있어요."
                style={{ paddingVertical: space.x8 }}
              />
            ) : (
              items.map((item, i) => (
                <Fragment key={item.id}>
                  {i > 0 && <Divider inset={space.x5} />}
                  <GuidanceItem item={item} />
                </Fragment>
              ))
            )}
          </Section>
        )}
      </>
    );
  }

  return (
    <Screen
      kind="push"
      title="지도 요청"
      backFallback="/(parent)/(tabs)/menu"
      refreshing={q.isRefreshing}
      onRefresh={childId ? () => void q.refresh() : undefined}
      maxWidth={isTablet ? 640 : undefined}>
      <Stack>
        <ChildChips />
        {body}
      </Stack>
    </Screen>
  );
}

function ListSkeleton() {
  return (
    <View style={s.skel}>
      <Skeleton style={{ width: 120, height: 22 }} />
      {[0, 1].map((i) => (
        <View key={i} style={{ gap: space.x2_5 }}>
          <Skeleton style={{ width: 60, height: 20, borderRadius: radius.r1 }} />
          <Skeleton style={{ width: '95%', height: 18 }} />
          <Skeleton style={{ width: '45%', height: 16 }} />
          <Skeleton style={{ height: 56, borderRadius: radius.r3 }} />
          <Skeleton style={{ width: '45%', height: 16 }} />
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  skel: { backgroundColor: color.bg.layerDefault, borderRadius: radius.r5, padding: space.x5, gap: space.x5 },
});
