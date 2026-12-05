// 지도 요청 한 건의 상태·진행 단계 — 순수 함수만 둔다 (화면은 guidance-item.tsx).
// RN·Expo·'@/' 별칭을 import 하지 않는다: 루트 vitest 가 상대 경로로 가져다 테스트한다
// (src/lib/__tests__/mobile-guidance-progress.test.ts).

/** ParentInquiry(@/lib/api/parent-services) 에서 여기서 쓰는 필드만 */
export type GuidanceLike = {
  createdAt: string;
  checked: boolean;
  checkedAt: string | null;
  channel?: string | null;
  /** 운영진·AI 안내가 앱으로 남긴 답장 (문의 답장과 같은 것) */
  reply?: { content: string; repliedAt: string | null; by: string } | null;
  instructions?: {
    content: string;
    sentAt: string;
    ackedAt: string | null;
    result?: { note: string; at: string | null } | null;
  }[];
};

/** waiting 전달 대기 · checked 전달 없이 확인만 · sent 전달 완료 · acked 학생 확인 · result 경과 도착 */
export type GuidanceStatus = 'waiting' | 'checked' | 'sent' | 'acked' | 'result';

export type GuidanceStep = {
  title: string;
  /** 끝난 단계인지 (아직이면 흐리게 그린다) */
  done: boolean;
  /** 단계가 끝난 시각 (ISO) */
  at?: string | null;
  /** 상자에 그대로 보여 주는 글 — 학생에게 전달한 문장 · 이후 경과 */
  quote?: string;
  /** 덧붙이는 한 줄 */
  note?: string;
};

/** 받침에 맞춘 "(으)로" — 카카오톡으로 · 문자로 · 전화로 */
function ro(word: string) {
  const jong = (word.charCodeAt(word.length - 1) - 0xac00) % 28;
  return jong > 0 && jong !== 8 ? '으로' : '로';
}

/** 전달이 여러 번이면 경과가 하나라도 오면 result, 전부 확인해야 acked */
export function guidanceStatus(item: GuidanceLike): GuidanceStatus {
  const sent = item.instructions ?? [];
  if (sent.length === 0) return item.checked ? 'checked' : 'waiting';
  if (sent.some((it) => it.result)) return 'result';
  return sent.every((it) => it.ackedAt) ? 'acked' : 'sent';
}

/** 요청 접수 → 학생에게 전달 → 학생 확인 → 이후 경과. 전달이 여러 번이면 전달마다 뒤 세 단계를 되풀이한다 */
export function guidanceSteps(item: GuidanceLike): GuidanceStep[] {
  const sent = item.instructions ?? [];
  const steps: GuidanceStep[] = [
    {
      title: '요청 접수',
      done: true,
      at: item.createdAt,
      // 앱 밖에서 보낸 요청을 운영진이 등록한 경우
      note: item.channel ? `${item.channel}${ro(item.channel)} 주신 요청` : undefined,
    },
  ];

  // 학생에게 전달하기 전·후로 선생님이 학부모에게 남긴 말
  if (item.reply) {
    steps.push({ title: `${item.reply.by} 답장`, done: true, at: item.reply.repliedAt, quote: item.reply.content });
  }

  if (sent.length === 0) {
    if (item.checked) {
      // 전달 없이 확인만 한 요청 — 여기서 끝난 것이라 남은 단계를 그리지 않는다
      steps.push({
        title: '선생님 확인',
        done: true,
        at: item.checkedAt,
        note: '선생님이 확인했어요. 학생에게 따로 전달한 내용은 없어요.',
      });
    } else {
      steps.push(
        { title: '학생에게 전달', done: false, note: '선생님이 확인한 뒤 전달해요' },
        { title: '학생 확인', done: false },
        { title: '이후 경과', done: false },
      );
    }
    return steps;
  }

  for (const it of sent) {
    steps.push(
      { title: '학생에게 전달', done: true, at: it.sentAt, quote: it.content },
      { title: '학생 확인', done: !!it.ackedAt, at: it.ackedAt, note: it.ackedAt ? undefined : '아직 확인 전' },
      it.result
        ? { title: '이후 경과', done: true, at: it.result.at, quote: it.result.note }
        : { title: '이후 경과', done: false, note: '선생님이 남기면 여기에 보여요' },
    );
  }
  return steps;
}
