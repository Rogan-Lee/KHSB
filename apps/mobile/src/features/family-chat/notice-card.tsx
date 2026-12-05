import { useRouter, type Href } from 'expo-router';
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  FileText,
  LogIn,
  LogOut,
  ThumbsUp,
  Undo2,
  type LucideIcon,
} from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Button, IconTile, Text, color, radius, space } from '@/design';
import type { FamilyNoticeCard } from '@/lib/api/family-chat';
import { resolveNotificationHref } from '@/lib/notification-routes';

const ICONS: Record<FamilyNoticeCard['icon'], LucideIcon> = {
  enter: LogIn,
  leave: LogOut,
  return: Undo2,
  merit: ThumbsUp,
  demerit: CircleAlert,
  report: FileText,
  approved: CircleCheck,
  rejected: CircleX,
};

/** 서버가 준 경로를 알림과 같은 허용 목록으로 거른다 (?section= 같은 값은 그대로 붙인다) */
function actionHref(url: string) {
  const [path, query] = url.split('?');
  const href = resolveNotificationHref({ url: path });
  if (!href) return null;
  return (query ? `${href}?${query}` : href) as Href;
}

/**
 * 가족 톡방 자동 안내 카드 — 입퇴실은 아이콘 한 줄, 나머지는 머리띠 + 항목 + 버튼(학부모).
 * 웹 운영진 화면(src/components/family-chat/notice-card.tsx)과 같은 모양.
 */
export function NoticeCard({ card, first }: { card: FamilyNoticeCard; first: boolean }) {
  const router = useRouter();
  // 서버가 나중에 새 아이콘을 보내도 깨지지 않게
  const Icon = ICONS[card.icon] ?? FileText;
  const corner = first ? { borderTopLeftRadius: radius.r1_5 } : null;

  if (card.layout === 'compact') {
    return (
      <View style={[s.card, s.compact, corner]}>
        <IconTile icon={Icon} tone="brand" size={40} />
        <View style={s.grow}>
          <View style={s.compactHead}>
            <Text variant="t5-bold">{card.title}</Text>
            {card.rows[0] ? (
              <Text variant="t4-medium" color="neutralMuted" tabular>
                {card.rows[0].value}
              </Text>
            ) : null}
          </View>
          <Text variant="t3-regular" color="neutralMuted" lineBreakStrategyIOS="hangul-word">
            {card.body}
          </Text>
        </View>
      </View>
    );
  }

  const href = card.action ? actionHref(card.action.url) : null;
  return (
    <View style={[s.card, corner]}>
      <View style={s.banner}>
        <View style={s.grow}>
          <Text variant="t2-medium" color="neutralMuted">
            강한선배
          </Text>
          <Text variant="t7-bold" lineBreakStrategyIOS="hangul-word">
            {card.title}
          </Text>
        </View>
        <Icon size={40} color={color.fg.brand} strokeWidth={1.8} />
      </View>
      <View style={s.body}>
        <Text variant="t4-regular" lineBreakStrategyIOS="hangul-word">
          {card.body}
        </Text>
        {card.rows.length > 0 ? (
          <View style={s.rows}>
            {card.rows.map((row) => (
              <View key={row.label} style={s.row}>
                <Text variant="t3-regular" color="neutralMuted" style={s.label}>
                  {row.label}
                </Text>
                <Text variant="t4-medium" lineBreakStrategyIOS="hangul-word" style={s.grow}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
        {href && card.action ? (
          <Button
            variant={card.icon === 'report' ? 'primary' : 'gray'}
            size="md"
            block
            onPress={() => router.push(href)}>
            {card.action.label}
          </Button>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    width: 320,
    maxWidth: '100%',
    borderRadius: radius.r5,
    backgroundColor: color.bg.layerDefault,
    overflow: 'hidden',
  },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2_5,
    paddingHorizontal: space.x3_5,
    paddingVertical: space.x3,
  },
  grow: { flex: 1, minWidth: 0 },
  compactHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.x2 },
  banner: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.x2,
    paddingHorizontal: space.x4,
    paddingVertical: space.x3_5,
    backgroundColor: color.bg.brandWeak,
  },
  body: { gap: space.x3, paddingHorizontal: space.x4, paddingTop: space.x3_5, paddingBottom: space.x4 },
  rows: {
    gap: space.x1_5,
    paddingTop: space.x3,
    borderTopWidth: 1,
    borderTopColor: color.stroke.neutralSubtle,
  },
  row: { flexDirection: 'row', gap: space.x3 },
  label: { width: 36 },
});
