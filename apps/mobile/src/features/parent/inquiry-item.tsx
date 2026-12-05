import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Badge, color, MASCOT, Press, radius, space, Text } from '@/design';
import type { ParentInquiry } from '@/lib/api/parent-services';

import { kstDateTimeLabel, kstRelativeLabel } from './notice-format';

/** 보낸 문의 한 건 — 종류 · 확인 상태 · 내용(길면 눌러서 펼치기) · 보낸 시각 · 받은 답장 · 학생에게 전달한 지시 */
export function InquiryItem({ item }: { item: ParentInquiry }) {
  const [open, setOpen] = useState(false);
  const long = item.content.length > 90 || item.content.split('\n').length > 3;
  const sent = item.instructions ?? [];
  const reply = item.reply;
  // AI 안내 답장은 운영진 확인 전에도 온다 — 답이 보이는데 "확인 대기"로 읽히지 않게
  const status = sent.length > 0 ? '전달 완료' : reply ? '답장 완료' : item.checked ? '확인됨' : '확인 대기';

  return (
    <Press
      onPress={long ? () => setOpen((v) => !v) : undefined}
      disabled={!long}
      scale={0}
      pressedBg={long}
      accessibilityRole={long ? 'button' : 'text'}
      accessibilityLabel={`${item.kindLabel} 문의, ${status}, ${item.content}${reply ? `, ${reply.by} 답장, ${reply.content}` : ''}`}
      accessibilityHint={long ? (open ? '눌러서 접기' : '눌러서 전체 보기') : undefined}
      style={s.item}>
      <View style={s.meta}>
        <Badge tone="gray">{item.kindLabel}</Badge>
        <Badge tone={status === '확인 대기' ? 'warn' : 'ok'}>{status}</Badge>
        <Text variant="t3-regular" color="neutralSubtle" tabular style={{ marginLeft: 'auto' }}>
          {kstRelativeLabel(item.createdAt)}
        </Text>
      </View>
      <Text variant="t5-regular" numberOfLines={open ? undefined : 3}>
        {item.content}
      </Text>
      {long && (
        <Text variant="t4-medium" color="neutralSubtle">
          {open ? '접기' : '더 보기'}
        </Text>
      )}
      {item.checked && item.checkedAt && (
        <Text variant="t3-regular" color="neutralSubtle" tabular>
          {kstDateTimeLabel(item.checkedAt)}에 확인했어요
        </Text>
      )}
      {reply && (
        <View style={s.sent}>
          <View style={s.meta}>
            {reply.ai && <Avatar name={reply.by} size={20} image={MASCOT} />}
            <Text variant="t3-bold" color="neutralMuted">
              {reply.by} 답장
            </Text>
            {reply.repliedAt && (
              <Text variant="t3-regular" color="neutralSubtle" tabular style={{ marginLeft: 'auto' }}>
                {kstRelativeLabel(reply.repliedAt)}
              </Text>
            )}
          </View>
          <Text variant="t4-regular">{reply.content}</Text>
        </View>
      )}
      {sent.length > 0 && (
        <View style={s.sent}>
          <Text variant="t3-bold" color="neutralMuted">
            학생에게 전달했어요
          </Text>
          {sent.map((it, i) => (
            <View key={i} style={{ gap: space.x0_5 }}>
              <Text variant="t4-regular">{it.content}</Text>
              <Text variant="t3-regular" color={it.ackedAt ? 'neutralSubtle' : 'warning'} tabular>
                {kstRelativeLabel(it.sentAt)} 전달 ·{' '}
                {it.ackedAt ? `학생 확인 ${kstDateTimeLabel(it.ackedAt)}` : '학생 확인 전'}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Press>
  );
}

const s = StyleSheet.create({
  item: {
    marginHorizontal: space.x2,
    paddingHorizontal: space.x3,
    paddingVertical: space.x3_5,
    borderRadius: radius.r4,
    gap: space.x2,
  },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.x1_5, flexWrap: 'wrap' },
  sent: {
    marginTop: space.x1,
    borderRadius: radius.r3_5,
    backgroundColor: color.bg.layerFill,
    paddingHorizontal: space.x4,
    paddingVertical: space.x3_5,
    gap: space.x2_5,
  },
});
