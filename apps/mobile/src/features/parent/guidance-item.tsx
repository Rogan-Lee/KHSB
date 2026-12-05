import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Badge, color, Press, radius, space, Text, type Tone } from '@/design';
import type { ParentInquiry } from '@/lib/api/parent-services';

import { guidanceStatus, guidanceSteps, type GuidanceStatus, type GuidanceStep } from './guidance-progress';
import { kstDateTimeLabel, kstRelativeLabel } from './notice-format';

const STATUS: Record<GuidanceStatus, { label: string; tone: Tone }> = {
  waiting: { label: '전달 대기', tone: 'warn' },
  checked: { label: '확인됨', tone: 'gray' },
  sent: { label: '전달 완료', tone: 'info' },
  acked: { label: '학생 확인', tone: 'ok' },
  result: { label: '경과 도착', tone: 'brand' },
};

/** 보낸 지도 요청 한 건 — 상태 · 내가 쓴 요청(길면 눌러서 펼치기) · 진행 단계 */
export function GuidanceItem({ item }: { item: ParentInquiry }) {
  const [open, setOpen] = useState(false);
  const long = item.content.length > 90 || item.content.split('\n').length > 3;
  const status = STATUS[guidanceStatus(item)];

  return (
    <View style={s.item}>
      <View style={s.meta}>
        <Badge tone={status.tone}>{status.label}</Badge>
        <Text variant="t3-regular" color="neutralSubtle" tabular style={{ marginLeft: 'auto' }}>
          {kstRelativeLabel(item.createdAt)}
        </Text>
      </View>
      <Press
        onPress={long ? () => setOpen((v) => !v) : undefined}
        disabled={!long}
        scale={0}
        pressedBg={long}
        accessibilityRole={long ? 'button' : 'text'}
        accessibilityLabel={`지도 요청, ${status.label}, ${item.content}`}
        accessibilityHint={long ? (open ? '눌러서 접기' : '눌러서 전체 보기') : undefined}
        style={s.request}>
        <Text variant="t5-regular" numberOfLines={open ? undefined : 3}>
          {item.content}
        </Text>
        {long && (
          <Text variant="t4-medium" color="neutralSubtle">
            {open ? '접기' : '더 보기'}
          </Text>
        )}
      </Press>
      <Steps steps={guidanceSteps(item)} />
    </View>
  );
}

// 세로 단계 표시 — 키트에 단계(Stepper) 컴포넌트가 없어 오늘 타임라인(today-timeline.tsx)과 같은 점·선 모양으로 그린다.
function Steps({ steps }: { steps: GuidanceStep[] }) {
  return (
    <View accessibilityRole="list">
      {steps.map((st, i) => {
        const last = i === steps.length - 1;
        const time = st.at ? kstDateTimeLabel(st.at) : null;
        return (
          <View
            key={i}
            style={s.step}
            accessible
            accessibilityLabel={[st.title, time, st.quote, st.note].filter(Boolean).join(', ')}>
            <View style={s.rail}>
              <View style={[s.dot, st.done ? s.dotDone : s.dotWait]} />
              {!last && <View style={s.line} />}
            </View>
            <View style={[s.stepBody, !last && { paddingBottom: space.x4 }]}>
              <View style={s.stepHead}>
                <Text variant="t4-bold" color={st.done ? 'neutral' : 'neutralSubtle'}>
                  {st.title}
                </Text>
                {time != null && (
                  <Text variant="t3-regular" color="neutralSubtle" tabular>
                    {time}
                  </Text>
                )}
              </View>
              {st.quote != null && (
                <View style={s.quote}>
                  <Text variant="t4-regular">{st.quote}</Text>
                </View>
              )}
              {st.note != null && (
                <Text variant="t3-regular" color="neutralSubtle">
                  {st.note}
                </Text>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const DOT = 12;

const s = StyleSheet.create({
  item: { paddingHorizontal: space.x5, paddingVertical: space.x4, gap: space.x3 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.x1_5 },
  // 눌림 배경이 글자에 붙지 않게 안쪽 여백을 주고, 그만큼 바깥으로 당겨 글줄을 맞춘다
  request: {
    marginHorizontal: -space.x2,
    marginVertical: -space.x1,
    paddingHorizontal: space.x2,
    paddingVertical: space.x1,
    borderRadius: radius.r2,
    gap: space.x1,
  },
  step: { flexDirection: 'row', alignItems: 'stretch' },
  rail: { width: 20, alignItems: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 2, marginTop: 4 },
  dotDone: { backgroundColor: color.fg.neutral, borderColor: color.fg.neutral },
  dotWait: { backgroundColor: color.bg.layerDefault, borderColor: color.palette.gray500 },
  line: { flex: 1, width: 2, marginTop: 4, marginBottom: -4, backgroundColor: color.stroke.neutralWeak },
  stepBody: { flex: 1, minWidth: 0, gap: space.x1, paddingLeft: space.x2 },
  stepHead: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: space.x2 },
  quote: {
    borderRadius: radius.r3,
    backgroundColor: color.bg.layerFill,
    paddingHorizontal: space.x3_5,
    paddingVertical: space.x3,
  },
});
