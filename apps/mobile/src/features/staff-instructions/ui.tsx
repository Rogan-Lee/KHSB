import { PencilLine, RotateCcw, Send, Trash2, TriangleAlert } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Badge,
  BottomSheet,
  Button,
  FullSheet,
  ListRow,
  Notice,
  Stack,
  Text,
  TextField,
  color,
  confirm,
  radius,
  space,
  toast,
} from '@/design';
import { formatDecidedAt, formatInboxTime } from '@/features/staff-inbox/time';
import { DetailPanel, errorText } from '@/features/staff-inbox/ui';
import { shareMessage } from '@/features/staff-learning/share';
import {
  INSTRUCTION_MAX_LEN,
  REPLY_MAX_LEN,
  RESULT_MAX_LEN,
  channelLabel,
  discardInstructionDraft,
  isResultDue,
  mentionsParent,
  recordInstructionResult,
  recordParentReply,
  regenerateInstructionDraft,
  sendInstruction,
  type PendingParentRequest,
  type StaffInstruction,
} from '@/lib/api/instructions';
import { checkCommunication } from '@/lib/api/staff-ops';

const KIND_RE = /^\[([^\]]{1,10})\]\s*/;

/** "[학습] 수학 더 시켜 주세요" → 종류 "학습" · 본문 */
export function splitKind(content: string) {
  const m = KIND_RE.exec(content);
  return m ? { kind: m[1], text: content.slice(m[0].length) } : { kind: null, text: content };
}

/** 학생에게 전달할 내용 입력 — 글자 수 · 출처 안내 · 부모님 언급 경고 */
export function InstructionField({
  header,
  value,
  onChangeText,
  editable = true,
  placeholder,
}: {
  header?: ReactNode;
  value: string;
  onChangeText: (v: string) => void;
  editable?: boolean;
  placeholder?: string;
}) {
  return (
    <View style={{ gap: space.x2 }}>
      {header != null ? <View style={s.row}>{header}</View> : null}
      <TextField
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        multiline
        minHeight={120}
        maxLength={INSTRUCTION_MAX_LEN}
        showCount
        editable={editable}
        description="학생에게는 학부모 요청이라는 게 보이지 않아요. 보낸 사람 이름으로만 전달돼요."
      />
      {mentionsParent(value) ? (
        <Notice tone="warn" icon={TriangleAlert}>
          문장에 부모님을 떠올리게 하는 말이 있어요. 학생에게 그대로 보여요.
        </Notice>
      ) : null}
    </View>
  );
}

/** 답장을 보낸 것으로 기록 — 보낸 글·사람·시각이 남는다. 성공하면 true */
async function saveParentReply(id: string, text: string) {
  try {
    await recordParentReply(id, text);
    toast('답장을 보낸 것으로 기록했어요', 'success');
    return true;
  } catch (e) {
    toast(errorText(e, '답장을 기록하지 못했어요'), 'error');
    return false;
  }
}

/**
 * 앱을 쓰지 않는 학부모에게는 알림이 가지 않는다 — 서버가 만든 답장 글을 지금 보낼지 묻고 공유 시트(카카오톡·문자)를 연 뒤,
 * 보냈는지 물어 기록한다. 대화상자와 공유 시트는 화면과 따로 뜨므로, 부른 화면이 닫힌 뒤에도 이어진다.
 */
async function offerParentReply(item: StaffInstruction, onRecorded: () => void) {
  const text = item.replyText;
  if (!text) return;
  const ok = await confirm({
    title: '학부모님께 답장을 보낼까요?',
    message:
      '이 학부모님은 앱을 쓰지 않아서 알림을 받지 못해요. 카카오톡이나 문자로 직접 보내 주세요. 나중에 전달한 글에서 보낼 수도 있어요.',
    confirmText: '답장 보내기',
    cancelText: '나중에',
  });
  if (!ok) return;
  const outcome = await shareMessage(text);
  if (outcome === 'failed') return;
  // 안드로이드는 공유 시트를 닫기만 해도 보냈다고 알려 준다 — 실제로 보냈는지는 사람에게 묻는다
  const sent = await confirm({
    title: '답장을 보냈나요?',
    message: '보냈으면 보낸 글과 시각을 기록해 둘게요.',
    confirmText: '보냈어요',
    cancelText: '아직',
  });
  if (sent && (await saveParentReply(item.id, text))) onRecorded();
}

/**
 * 전달한 글 한 건 — 출처(학부모 요청 원문) · 보낸 사람 · 학생 확인 · 결과 · 학부모 답장(직접 보내고 기록).
 * onChanged 는 결과·답장 기록을 저장한 뒤 목록을 다시 불러온다.
 */
export function InstructionItem({
  item,
  showStudent = false,
  onChanged,
}: {
  item: StaffInstruction;
  showStudent?: boolean;
  onChanged: () => void;
}) {
  const [resultOpen, setResultOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const request = item.request ? { ...splitKind(item.request.content), by: item.request.createdByName } : null;
  const channel = channelLabel(item.request?.channel);
  const { result, reply, replyText } = item;
  // 아직 알리지 않은 내용이 있다 — 답장을 직접 보내고 기록해야 한다
  const replyDue = item.replyDue === true;
  // 결과는 학부모 요청으로 전달한 글에만 남긴다. 예전 서버는 result 를 보내지 않으므로(undefined) 그때는 숨긴다
  const canRecord = !!request && !!item.sentAt && result !== undefined;
  // 앱을 쓰지 않는 학부모 — 알림이 가지 않으니 답장을 운영진이 직접 보낸다
  const byHand = item.request?.parentInApp === false;
  return (
    <View style={{ gap: space.x2 }}>
      <View style={s.row}>
        {request ? <Badge tone="brand">학부모 요청</Badge> : <Badge tone="gray">바로 전달</Badge>}
        {channel ? <Badge tone="gray">{channel}</Badge> : null}
        {item.ackedAt ? <Badge tone="ok">학생 확인</Badge> : <Badge tone="warn">확인 전</Badge>}
        {replyDue ? <Badge tone="warn">답장 보낼 때</Badge> : null}
        {isResultDue(item) ? <Badge tone="warn">결과 남길 때</Badge> : null}
      </View>
      {showStudent ? <Text variant="t5-bold">{`${item.student.name} · ${item.student.grade}`}</Text> : null}
      <Text variant="t5-regular" selectable>
        {item.content}
      </Text>
      {request ? (
        <View style={s.quote}>
          <View style={s.row}>
            <Text variant="t3-bold" color="neutralMuted">
              {`학부모 요청 · ${request.by}`}
            </Text>
            {request.kind ? <Badge tone="gray">{request.kind}</Badge> : null}
          </View>
          <Text variant="t4-regular" color="neutralMuted" selectable>
            {request.text}
          </Text>
        </View>
      ) : null}
      {result ? (
        <View style={s.quote}>
          <Text variant="t3-bold" color="neutralMuted">
            {['결과', result.byName, result.at ? formatDecidedAt(result.at) : null].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="t4-regular" selectable>
            {result.note}
          </Text>
        </View>
      ) : null}
      <Text variant="t3-regular" color="neutralSubtle">
        {[
          item.sentByName ? `보낸 사람 ${item.sentByName}` : null,
          item.sentAt ? formatDecidedAt(item.sentAt) : null,
          item.ackedAt ? `학생 확인 ${formatDecidedAt(item.ackedAt)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {reply ? (
        <View style={s.quote}>
          <Text variant="t3-bold" color="neutralMuted">
            {['보낸 답장', reply.byName, formatDecidedAt(reply.at)].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="t4-regular" color="neutralMuted" numberOfLines={4} selectable>
            {reply.text}
          </Text>
        </View>
      ) : null}
      {replyText && replyDue ? (
        <Notice tone="info">
          {reply
            ? '지난 답장 뒤에 새 내용이 생겼어요. 답장을 다시 보내 주세요.'
            : '이 학부모님은 앱을 쓰지 않아요. 답장을 카카오톡이나 문자로 직접 보내고 기록해 주세요.'}
        </Notice>
      ) : null}
      {canRecord || replyText ? (
        <View style={s.actions}>
          {canRecord ? (
            <Button variant="weak" size="md" icon={PencilLine} onPress={() => setResultOpen(true)} style={s.action}>
              {result ? '결과 고치기' : '결과 남기기'}
            </Button>
          ) : null}
          {replyText ? (
            <Button
              variant={replyDue ? 'primary' : 'weak'}
              size="md"
              icon={Send}
              onPress={() => setReplyOpen(true)}
              style={s.action}>
              학부모 답장
            </Button>
          ) : null}
        </View>
      ) : null}
      {resultOpen ? (
        <ResultSheet
          item={item}
          byHand={byHand}
          onClose={() => setResultOpen(false)}
          onSaved={() => {
            setResultOpen(false);
            onChanged();
          }}
          onChanged={onChanged}
        />
      ) : null}
      {replyOpen && replyText ? (
        <ReplySheet
          id={item.id}
          studentName={item.student.name}
          initial={replyText}
          onClose={() => setReplyOpen(false)}
          onSaved={() => {
            setReplyOpen(false);
            onChanged();
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * 학부모 답장 — 만들어 둔 글을 고쳐 써서 공유 시트(카카오톡·문자)로 직접 보내고, 보냈어요를 누르면 보낸 글·사람·시각이 남는다.
 * 열 때마다 새로 마운트해서 지금 상태(학생 확인·결과)가 들어간 글에서 시작한다. 키보드·아래 여백은 BottomSheet 가 맡는다.
 */
function ReplySheet({
  id,
  studentName,
  initial,
  onClose,
  onSaved,
}: {
  id: string;
  studentName: string;
  initial: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const value = text.trim();

  async function share() {
    if (!value || busy) return;
    setBusy('share');
    try {
      await shareMessage(value);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (value.length < 2 || busy) return;
    setBusy('save');
    if (await saveParentReply(id, value)) onSaved();
    else setBusy(null);
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      dismissible={busy !== 'save'}
      title="학부모 답장"
      description={`${studentName} 학생 학부모님께 카카오톡이나 문자로 직접 보내는 글이에요.`}
      footer={
        <>
          <Button
            variant="gray"
            size="lg"
            loading={busy === 'share'}
            disabled={!value || busy === 'save'}
            onPress={() => void share()}
            style={{ flex: 1 }}>
            보내기
          </Button>
          <Button
            variant="primary"
            size="lg"
            loading={busy === 'save'}
            disabled={value.length < 2 || busy === 'share'}
            onPress={() => void save()}
            style={{ flex: 1 }}>
            보냈어요
          </Button>
        </>
      }>
      <TextField
        value={text}
        onChangeText={setText}
        multiline
        minHeight={180}
        maxLength={REPLY_MAX_LEN}
        showCount
        editable={busy !== 'save'}
        description="고쳐 써도 돼요. 보낸 뒤 보냈어요를 누르면 보낸 글과 시각이 기록돼요."
      />
    </BottomSheet>
  );
}

/**
 * 전달한 뒤의 결과 남기기·고치기 — 요청한 학부모에게 전달되고 학생에게는 보이지 않는다.
 * 열 때마다 새로 마운트해서 입력이 저장된 결과에서 시작한다. 키보드·아래 여백은 BottomSheet 가 맡는다.
 */
function ResultSheet({
  item,
  byHand,
  onClose,
  onSaved,
  onChanged,
}: {
  item: StaffInstruction;
  byHand: boolean;
  onClose: () => void;
  onSaved: () => void;
  /** 답장 기록까지 끝난 뒤 목록을 다시 불러온다 */
  onChanged: () => void;
}) {
  const before = item.result?.note ?? null;
  const [note, setNote] = useState(before ?? '');
  const [saving, setSaving] = useState(false);
  const value = note.trim();
  // 서버는 2자부터 받는다. 그대로 다시 저장하면 쓴 사람·시각만 바뀌므로 막는다
  const canSave = value.length >= 2 && value !== before;

  async function save() {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const { item: saved } = await recordInstructionResult(item.id, value);
      toast(before == null ? '결과를 남겼어요' : '결과를 고쳤어요', 'success');
      onSaved();
      // 앱을 쓰지 않는 학부모에게는 결과도 알림으로 가지 않는다 — 결과가 들어간 답장을 지금 보낼지 묻는다
      if (byHand) void offerParentReply(saved, onChanged);
    } catch (e) {
      // 성공하면 시트가 닫히므로 실패했을 때만 다시 누를 수 있게 푼다
      toast(errorText(e, '결과를 저장하지 못했어요'), 'error');
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      dismissible={!saving}
      title={before == null ? '결과 남기기' : '결과 고치기'}
      description={`전달한 뒤 ${item.student.name} 학생이 어떻게 했는지 적어 주세요.`}
      footer={
        <>
          <Button variant="gray" size="lg" disabled={saving} onPress={onClose} style={{ flex: 1 }}>
            취소
          </Button>
          <Button
            variant="primary"
            size="lg"
            loading={saving}
            disabled={!canSave}
            onPress={() => void save()}
            style={{ flex: 1 }}>
            저장
          </Button>
        </>
      }>
      <TextField
        value={note}
        onChangeText={setNote}
        placeholder="예: 이번 주 수학 숙제를 빠짐없이 해 왔어요"
        multiline
        minHeight={120}
        maxLength={RESULT_MAX_LEN}
        showCount
        editable={!saving}
        description={
          byHand
            ? '학생에게는 보이지 않아요. 이 학부모님은 앱을 쓰지 않아서, 저장한 뒤 답장을 직접 보내 주세요.'
            : before == null
              ? '요청한 학부모님께 전달돼요. 학생에게는 보이지 않아요.'
              : '요청한 학부모님께 보이는 글이 알림 없이 바뀌어요. 학생에게는 보이지 않아요.'
        }
      />
    </BottomSheet>
  );
}

export function PendingRequestRow({
  item,
  selected,
  onPress,
}: {
  item: PendingParentRequest;
  selected: boolean;
  onPress: () => void;
}) {
  const { kind, text } = splitKind(item.content);
  const channel = channelLabel(item.channel);
  return (
    <ListRow
      align="start"
      onPress={onPress}
      style={selected ? { backgroundColor: color.bg.neutralWeak } : undefined}
      meta={
        kind || channel || item.draft ? (
          <>
            {kind ? <Badge tone="gray">{kind}</Badge> : null}
            {channel ? <Badge tone="gray">{channel}</Badge> : null}
            {item.draft ? <Badge tone="violet">AI 초안</Badge> : null}
          </>
        ) : undefined
      }
      title={
        <Text variant="t5-medium" numberOfLines={2}>
          {text}
        </Text>
      }
      description={
        <Text variant="t3-regular" color="neutralSubtle" numberOfLines={1}>
          {`${item.student.name} · ${item.student.grade} · ${item.createdByName} · ${formatInboxTime(item.createdAt)}`}
        </Text>
      }
    />
  );
}

/**
 * 학부모 요청 처리 — AI 초안을 고쳐 보내기 · 초안 다시 · 초안 버리기 · 확인만.
 * 폰은 전체 화면 시트, 태블릿은 오른쪽 패널(inline). onDone 은 요청이 목록에서 빠지는 처리 뒤.
 * 앱을 쓰지 않는 학부모의 요청이면 보낸 뒤에 답장을 지금 보낼지 묻는다.
 */
export function RequestDetail({
  item,
  inline = false,
  onClose,
  onDone,
  onChanged,
}: {
  item: PendingParentRequest;
  inline?: boolean;
  onClose: () => void;
  onDone: () => void;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState(item.draft);
  const [text, setText] = useState(item.draft?.content ?? '');
  const [busy, setBusy] = useState<'send' | 'regen' | 'discard' | 'check' | null>(null);
  const { kind, text: original } = splitKind(item.content);
  const channel = channelLabel(item.channel);
  // 앱을 쓰지 않는 학부모 — 전달 알림이 가지 않으니 보낸 뒤 답장을 운영진이 직접 보낸다
  const byHand = item.parentInApp === false;
  const content = text.trim();
  const edited = content !== '' && content !== (draft?.content ?? '').trim();

  async function send() {
    if (!content || busy) return;
    setBusy('send');
    try {
      const { item: sent } = await sendInstruction({
        studentId: item.student.id,
        content,
        requestId: item.id,
        draftId: draft?.id,
      });
      toast(`${item.student.name} 학생에게 전달했어요`, 'success');
      onDone();
      // 답장을 지금 보낼지는 onDone 뒤에 따로 묻는다 — 기다리지 않으므로 닫기·새로고침은 그대로 간다
      if (byHand) void offerParentReply(sent, onChanged);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function regenerate() {
    if (busy) return;
    if (edited) {
      const ok = await confirm({
        title: 'AI 초안을 다시 만들까요?',
        message: '지금 고친 내용은 새 초안으로 바뀌어요.',
        confirmText: '다시 만들기',
      });
      if (!ok) return;
    }
    setBusy('regen');
    try {
      const { draft: next } = await regenerateInstructionDraft(item.id);
      setDraft(next);
      setText(next.content);
      toast('AI 초안을 새로 만들었어요', 'success');
      onChanged();
    } catch (e) {
      // 422 — 시킬 일이 없다고 본 경우도 서버 문구 그대로
      toast(errorText(e, 'AI 초안을 만들지 못했어요'), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function discard() {
    if (!draft || busy) return;
    setBusy('discard');
    try {
      await discardInstructionDraft(draft.id);
      setDraft(null);
      setText('');
      toast('초안을 버렸어요', 'success');
      onChanged();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function checkOnly() {
    if (busy) return;
    const ok = await confirm({
      title: '전달하지 않고 확인만 할까요?',
      message: '학생에게는 아무것도 가지 않고, 이 요청은 처리한 걸로 바뀌어요.',
      confirmText: '확인만',
    });
    if (!ok) return;
    setBusy('check');
    try {
      await checkCommunication(item.student.id, item.id);
      toast('확인했어요', 'success');
      onDone();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function close() {
    if (edited && !busy) {
      const ok = await confirm({
        title: '보내지 않고 닫을까요?',
        message: '고친 내용이 사라져요.',
        confirmText: '닫기',
        destructive: true,
      });
      if (!ok) return;
    }
    onClose();
  }

  const body = (
    <Stack gap={space.x5}>
      <View style={{ gap: space.x2 }}>
        <View style={s.row}>
          <Badge tone="brand">학부모 요청</Badge>
          {channel ? <Badge tone="gray">{channel}</Badge> : null}
          {kind ? <Badge tone="gray">{kind}</Badge> : null}
        </View>
        <Text variant="t7-bold">{`${item.student.name} · ${item.student.grade}`}</Text>
        <Text variant="t4-regular" color="neutralSubtle">
          {`${item.createdByName} · ${formatDecidedAt(item.createdAt)}`}
        </Text>
      </View>

      {byHand ? (
        <Notice tone="info">
          이 학부모님은 앱을 쓰지 않아요. 학생에게 전달한 뒤 답장을 카카오톡이나 문자로 직접 보내 주세요.
        </Notice>
      ) : null}

      <View style={s.quote}>
        <Text variant="t5-regular" selectable>
          {original}
        </Text>
      </View>

      <InstructionField
        header={
          <>
            <Text variant="t5-medium">학생에게 전달할 내용</Text>
            {draft ? <Badge tone="violet">AI 초안</Badge> : null}
          </>
        }
        value={text}
        onChangeText={setText}
        editable={!busy}
        placeholder="학생에게 전달할 내용을 적어 주세요"
      />

      <View style={s.row}>
        <Button
          variant="weak"
          size="sm"
          icon={RotateCcw}
          loading={busy === 'regen'}
          disabled={!!busy}
          onPress={() => void regenerate()}>
          {draft ? 'AI 초안 다시' : 'AI 초안 만들기'}
        </Button>
        {draft ? (
          <Button
            variant="weak"
            size="sm"
            icon={Trash2}
            loading={busy === 'discard'}
            disabled={!!busy}
            onPress={() => void discard()}>
            초안 버리기
          </Button>
        ) : null}
      </View>
    </Stack>
  );

  const footer = (
    <>
      <Button
        variant="weak"
        size="lg"
        loading={busy === 'check'}
        disabled={!!busy && busy !== 'check'}
        onPress={() => void checkOnly()}
        style={{ flex: 1 }}>
        확인만
      </Button>
      <Button
        variant="primary"
        size="lg"
        loading={busy === 'send'}
        disabled={!content || (!!busy && busy !== 'send')}
        onPress={() => void send()}
        style={{ flex: 2 }}>
        학생에게 전달
      </Button>
    </>
  );

  if (inline) {
    return (
      <DetailPanel title="학부모 요청" onClose={() => void close()} footer={footer} surface="panel">
        {body}
      </DetailPanel>
    );
  }

  return (
    <FullSheet visible onClose={() => void close()} title="학부모 요청" footer={footer}>
      {body}
    </FullSheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.x1_5 },
  // 좁은 화면에서는 버튼이 다음 줄로 넘어간다
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.x2, marginTop: space.x1 },
  // 목록 안 버튼도 터치 영역 44 (md 기본 높이는 40)
  action: { height: 44 },
  quote: {
    backgroundColor: color.bg.layerFill,
    borderRadius: radius.r3,
    padding: space.x4,
    gap: space.x1_5,
  },
});
