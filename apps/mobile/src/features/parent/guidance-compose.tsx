import { Send } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Section, space, Text, TextField, toast } from '@/design';
import { sendInquiry } from '@/lib/api/parent-services';

// 보내기 전에 알아야 하는 세 가지 — 누가 전하는지 · 학생에게 무엇이 안 보이는지 · 결과를 어디서 보는지
const FACTS = [
  '선생님이 학생에게 직접 전달해요.',
  '학부모님이 요청하셨다는 것은 학생에게 보이지 않아요.',
  '전달한 문장과 학생이 확인한 시각, 이후 경과를 이 화면에서 볼 수 있어요.',
];

const MIN_LENGTH = 5;
const MAX_LENGTH = 1000;

/** 지도 요청 작성 — 안내 + 내용 + 보내기. 문의와 같은 API 에 kind GUIDE 로 보낸다 */
export function GuidanceCompose({
  studentId,
  studentName,
  onSent,
}: {
  studentId: string;
  studentName: string;
  onSent: () => void;
}) {
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = content.trim().length >= MIN_LENGTH;

  const send = async () => {
    if (busy) return;
    if (!ready) {
      toast(`요청 내용을 ${MIN_LENGTH}자 이상 적어 주세요`, 'error');
      return;
    }
    setBusy(true);
    try {
      await sendInquiry(studentId, 'GUIDE', content.trim());
      toast('지도 요청을 보냈어요. 진행 상황은 아래에서 볼 수 있어요', 'success');
      setContent('');
      onSent();
    } catch (e) {
      toast(e instanceof Error ? e.message : '보내지 못했어요', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="어떤 점을 지도해 드릴까요?"
      description={`${studentName} 학생에게 전했으면 하는 내용을 적어 주세요.`}>
      <View style={{ gap: space.x4 }}>
        <View style={{ gap: space.x1_5 }}>
          {FACTS.map((fact) => (
            <View key={fact} style={{ flexDirection: 'row', gap: space.x2 }}>
              <Text variant="t4-regular" color="neutralSubtle">
                ·
              </Text>
              <Text variant="t4-regular" color="neutralMuted" style={{ flex: 1 }}>
                {fact}
              </Text>
            </View>
          ))}
        </View>
        <TextField
          label="요청 내용"
          value={content}
          onChangeText={setContent}
          placeholder="예: 요즘 수학 숙제를 자주 미뤄요. 그날 숙제는 그날 끝내도록 말씀해 주세요."
          multiline
          minHeight={132}
          maxLength={MAX_LENGTH}
          showCount
        />
        <Button variant="primary" size="lg" block icon={Send} loading={busy} disabled={!ready} onPress={send}>
          지도 요청 보내기
        </Button>
      </View>
    </Section>
  );
}
