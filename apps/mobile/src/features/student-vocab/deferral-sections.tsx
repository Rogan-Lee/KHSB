import { CalendarOff } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Badge, EmptyState, IconTile, ListRow, Section, space, Text, TextField } from '@/design';
import { DateField } from '@/features/student-life/date-field';
import { addDays, fmtDateDow, todayKSTStr } from '@/features/student-life/format';
import { Field } from '@/features/student-life/ui';
import { REQUEST_STATUS } from '@/lib/api/student-life';
import type { VocabDeferral, VocabDeferralInput } from '@/lib/api/student-learning';

// 영단어 시험 연기 신청 — 학생 앱·학부모 앱 공용 폼과 내역.
// 검증은 서버 createVocabDeferral 이 한다(사후 3일·최대 31일·겹침·이미 본 날). 아래는 같은 범위 안내.

export const DEFERRAL_BACKFILL_DAYS = 3;
const MAX_AHEAD_DAYS = 90;
const MAX_REASON = 300;

export const DEFERRAL_NOTE = `지난 날짜는 ${DEFERRAL_BACKFILL_DAYS}일 전까지 신청할 수 있어요. 승인되면 그날부터 시험 일정이 하루씩 밀려요.`;

export const emptyDeferral = (): VocabDeferralInput => ({ fromDate: todayKSTStr(), toDate: todayKSTStr(), reason: '' });

/** 제출 전 안내 — 서버와 같은 문구. 문제 없으면 null */
export function deferralInputError(v: VocabDeferralInput): string | null {
  if (!v.fromDate || !v.toDate) return '연기할 날짜를 선택해 주세요';
  if (v.toDate < v.fromDate) return '끝나는 날이 시작일보다 빠를 수 없어요';
  if (!v.reason.trim()) return '사유를 입력해 주세요';
  return null;
}

export function DeferralForm({
  value,
  onChange,
  disabled,
}: {
  value: VocabDeferralInput;
  onChange: (patch: Partial<VocabDeferralInput>) => void;
  disabled?: boolean;
}) {
  const today = todayKSTStr();
  const min = addDays(today, -DEFERRAL_BACKFILL_DAYS);
  const max = addDays(today, MAX_AHEAD_DAYS);
  return (
    <Section>
      <View style={{ gap: space.x6 }}>
        <Field label="시작일">
          <DateField
            label="시작일"
            value={value.fromDate}
            // 시작일을 끝나는 날 뒤로 옮기면 끝나는 날도 따라온다 (하루짜리 신청이 기본)
            onChange={(fromDate) => onChange({ fromDate, ...(value.toDate < fromDate ? { toDate: fromDate } : {}) })}
            min={min}
            max={max}
            disabled={disabled}
          />
        </Field>
        <Field label="끝나는 날">
          <DateField
            label="끝나는 날"
            value={value.toDate}
            onChange={(toDate) => onChange({ toDate })}
            min={value.fromDate || min}
            max={max}
            disabled={disabled}
          />
        </Field>
        <TextField
          label="사유"
          value={value.reason}
          onChangeText={(reason) => onChange({ reason })}
          placeholder="예: 병원 진료가 있어요"
          maxLength={MAX_REASON}
          showCount
          multiline
          minHeight={120}
          editable={!disabled}
        />
      </View>
    </Section>
  );
}

function fmtPeriod(d: VocabDeferral): string {
  return d.fromDate === d.toDate ? fmtDateDow(d.fromDate) : `${fmtDateDow(d.fromDate)} ~ ${fmtDateDow(d.toDate)}`;
}

const REQUESTER_LABEL: Record<string, string> = { STUDENT: '학생', PARENT: '학부모', STAFF: '선생님' };

export function DeferralHistory({ items }: { items: VocabDeferral[] }) {
  if (items.length === 0) {
    return (
      <Section>
        <EmptyState
          icon={CalendarOff}
          title="아직 연기 신청 내역이 없어요"
          description="사정이 있어 시험을 못 보는 날은 미리 신청해 주세요."
          style={{ paddingVertical: space.x8 }}
        />
      </Section>
    );
  }
  return (
    <Section title="신청 내역" flush>
      {items.map((d) => {
        // 서버가 모르는 상태를 보내도 화면이 깨지지 않게
        const status = REQUEST_STATUS[d.status] ?? { label: d.status, tone: 'gray' as const };
        const by = REQUESTER_LABEL[d.requestedBy] ?? null;
        return (
          <ListRow
            key={d.id}
            align="start"
            leading={<IconTile icon={CalendarOff} tone="gray" />}
            meta={by ? <Badge>{`${by} 신청`}</Badge> : undefined}
            title={
              <Text variant="t5-medium" tabular>
                {fmtPeriod(d)}
              </Text>
            }
            description={
              <View>
                <Text variant="t4-regular" color="neutralSubtle" numberOfLines={2} style={s.reason}>
                  {d.reason}
                </Text>
                {d.decidedByName && d.status !== 'PENDING' ? (
                  <Text variant="t3-regular" color="neutralSubtle">
                    {`${d.decidedByName} 처리`}
                  </Text>
                ) : null}
              </View>
            }
            trailing={<Badge tone={status.tone}>{status.label}</Badge>}
          />
        );
      })}
    </Section>
  );
}

const s = StyleSheet.create({
  reason: { marginTop: space.x0_5 },
});
