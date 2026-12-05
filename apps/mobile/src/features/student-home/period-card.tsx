import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { ProgressBar, Section, space, Text } from '@/design';
import { kstHHMM } from '@/features/staff-ops/phone-locker';
import { fmtMinutes, kstToday } from '@/features/student-planner/planner';
import type { StudentHomeResponse } from '@/lib/api/student-home';

import { periodNow } from './period';

/** 지금 시각 — 30초마다, 앱이 다시 앞에 오면 바로 (운영진 휴대폰 검사 화면과 같은 방식) */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 30_000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') tick();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  return now;
}

/**
 * 학생 홈 — 지금 몇 교시인지, 쉬는 시간까지 얼마나 남았는지.
 * 교시표가 없거나(옛 서버) 마지막 교시가 끝났으면 그리지 않는다.
 * ponytail: 기기 시계로 센다(공부 타이머와 같음) — 어긋나는 기기가 나오면 홈 응답에 서버 시각을 실어 보정.
 */
export function PeriodCard({ schedule }: Pick<StudentHomeResponse, 'schedule'>) {
  const now = useNow();
  // 자정을 넘겨 받아 둔 교시표가 어제 것이 되면 숨긴다 — 홈을 다시 읽으면 오늘 표가 온다
  if (!schedule || schedule.date !== kstToday(new Date(now))) return null;
  const st = periodNow(schedule.periods, kstHHMM(now));
  if (st.kind === 'done') return null;

  if (st.kind === 'before') {
    const line = `${st.next.no}교시는 ${st.next.start}에 시작해요`;
    return (
      <Section>
        <Text variant="t6-bold" tabular>
          {line}
        </Text>
      </Section>
    );
  }

  const inClass = st.kind === 'class';
  const title = inClass ? `${st.period.no}교시` : st.meal ? '식사 시간' : '쉬는 시간';
  const left = inClass
    ? `${st.last ? '끝날 때까지' : st.mealNext ? '식사 시간까지' : '쉬는 시간까지'} ${fmtMinutes(st.minutes)}`
    : `${st.next.no}교시 시작까지 ${fmtMinutes(st.minutes)}`;
  const label = inClass
    ? `지금은 ${title}예요. ${left} 남았어요. ${st.period.start}부터 ${st.period.end}까지예요.`
    : `지금은 ${title}이에요. ${left} 남았어요.`;

  return (
    <Section>
      <View accessible accessibilityLabel={label}>
        <Text variant="t10-bold">{title}</Text>
        <Text variant="t5-medium" color="neutralMuted" tabular style={{ marginTop: space.x0_5 }}>
          {left}
        </Text>
        {inClass && (
          <>
            <ProgressBar value={st.progress} style={{ marginTop: space.x3 }} />
            <Text variant="t3-regular" color="neutralSubtle" tabular style={{ marginTop: space.x2 }}>
              {st.period.start} ~ {st.period.end}
            </Text>
          </>
        )}
      </View>
    </Section>
  );
}
