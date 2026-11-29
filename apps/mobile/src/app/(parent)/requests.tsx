import { Moon, Users, Wifi } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  EmptyState,
  ErrorState,
  IconTile,
  ListRow,
  Screen,
  Section,
  Segmented,
  space,
  Stack,
  Text,
} from '@/design';
import { useChildQuery } from '@/features/parent/child-query';
import { fmtDateDow, fmtDateTime, fmtRange, todayKSTStr } from '@/features/student-life/format';
import { KIND_ICON } from '@/features/student-life/network-sections';
import { SkeletonCard, SkeletonRow } from '@/features/student-life/ui';
import { parentServicePaths, type ParentRequestsResponse } from '@/lib/api/parent-services';
import { NETWORK_KIND_LABELS, REQUEST_STATUS } from '@/lib/api/student-life';
import { ChildChips, useParentChild } from '@/lib/parent-child';
import { useResponsive } from '@/lib/responsive';

// 쪽잠·네트워크 사용 신청 기록 — 자녀가 신청하고 직원이 승인·거절한 내역(최근 30일).
// 학생 화면(nap-sections · network-sections)과 같은 줄 모양. 학생 메모·사유는 보이고, 처리한 직원은 서버가 내려 주지 않는다.

type Tab = 'nap' | 'network';

export default function ParentRequestsScreen() {
  const { selected } = useParentChild();
  const { isTablet } = useResponsive();
  const childId = selected?.id ?? null;
  const q = useChildQuery<ParentRequestsResponse>(childId ? parentServicePaths.requests(childId) : null, childId);
  const [tab, setTab] = useState<Tab>('nap');
  const data = q.data;

  let body;
  if (!childId) {
    body = <EmptyState icon={Users} title="연결된 자녀가 없어요" description="자녀를 먼저 연결해 주세요." />;
  } else if (!data || q.isLoading) {
    body = q.error ? (
      <ErrorState message={q.error} onRetry={q.retry} />
    ) : (
      <SkeletonCard gap={space.x5}>
        {[0, 1, 2].map((i) => (
          <SkeletonRow key={i} icon={false} />
        ))}
      </SkeletonCard>
    );
  } else if (tab === 'nap') {
    body = <NapList naps={data.naps} days={data.days} />;
  } else {
    body = <NetworkList requests={data.network} days={data.days} />;
  }

  return (
    <Screen
      kind="push"
      title="쪽잠·네트워크 신청"
      backFallback="/(parent)/(tabs)/menu"
      refreshing={q.isRefreshing}
      onRefresh={childId ? () => void q.refresh() : undefined}
      maxWidth={isTablet ? 640 : undefined}>
      <Stack>
        <ChildChips />
        {childId && (
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'nap', label: data ? `쪽잠 ${data.naps.length}` : '쪽잠' },
              { value: 'network', label: data ? `네트워크 사용 ${data.network.length}` : '네트워크 사용' },
            ]}
          />
        )}
        {body}
      </Stack>
    </Screen>
  );
}

/** 학생이 적은 메모·사유 줄 — 비었으면 없음 */
function Reason({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Text variant="t4-regular" color="neutralMuted" style={{ marginTop: space.x0_5 }}>
      {text}
    </Text>
  );
}

/** 처리 시각 줄 — 대기 중이면 없음 */
function Decided({ at }: { at: string | null }) {
  if (!at) return null;
  return (
    <Text variant="t4-regular" color="neutralSubtle" tabular style={{ marginTop: space.x0_5 }}>
      {fmtDateTime(at)} 처리
    </Text>
  );
}

function NapList({ naps, days }: { naps: ParentRequestsResponse['naps']; days: number }) {
  if (naps.length === 0) {
    return (
      <Section>
        <EmptyState
          icon={Moon}
          title="쪽잠 신청 기록이 없어요"
          description={`최근 ${days}일 동안 신청한 쪽잠이 여기에 보여요.`}
          style={{ paddingVertical: space.x8 }}
        />
      </Section>
    );
  }
  const today = todayKSTStr();
  return (
    <Section title={`최근 ${days}일`} flush>
      {naps.map((n) => {
        const status = REQUEST_STATUS[n.status];
        return (
          <ListRow
            key={n.id}
            title={
              <Text variant="t5-medium" tabular>
                {n.startTime} · {n.durationMin}분
              </Text>
            }
            description={
              <View>
                <Text variant="t4-regular" color="neutralMuted" tabular>
                  {n.date === today ? '오늘' : fmtDateDow(n.date)}
                </Text>
                <Reason text={n.note} />
                <Decided at={n.decidedAt} />
              </View>
            }
            trailing={<Badge tone={status.tone}>{status.label}</Badge>}
          />
        );
      })}
    </Section>
  );
}

function NetworkList({ requests, days }: { requests: ParentRequestsResponse['network']; days: number }) {
  if (requests.length === 0) {
    return (
      <Section>
        <EmptyState
          icon={Wifi}
          title="네트워크 사용 신청 기록이 없어요"
          description={`최근 ${days}일 동안 신청한 와이파이·사이트·앱 사용이 여기에 보여요.`}
          style={{ paddingVertical: space.x8 }}
        />
      </Section>
    );
  }
  return (
    <Section title={`최근 ${days}일`} flush>
      {requests.map((r) => {
        const status = REQUEST_STATUS[r.status];
        return (
          <ListRow
            key={r.id}
            leading={<IconTile icon={KIND_ICON[r.kind]} tone="gray" />}
            meta={r.target ? <Badge>{NETWORK_KIND_LABELS[r.kind]}</Badge> : undefined}
            title={
              <Text variant="t5-medium" numberOfLines={1}>
                {r.target ?? NETWORK_KIND_LABELS[r.kind]}
              </Text>
            }
            description={
              <View>
                <Text variant="t4-regular" color="neutralMuted" tabular>
                  {fmtRange(r.startAt, r.endAt)}
                </Text>
                <Reason text={r.reason} />
                <Decided at={r.decidedAt} />
              </View>
            }
            trailing={<Badge tone={status.tone}>{status.label}</Badge>}
          />
        );
      })}
    </Section>
  );
}
