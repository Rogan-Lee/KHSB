// 할 일 목록 순서 — 웹 투두리스트·홈 대시보드(src/actions/todos.ts)와 운영진 앱 홈(mobile-staff-home.ts)이 같이 쓴다.

type OrderedTodo = {
  dueDate: Date | string | null;
  priority: string;
  createdAt?: Date | string;
};

const PRIORITY_RANK: Record<string, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };

const time = (value: Date | string | null | undefined, fallback: number) =>
  value ? new Date(value).getTime() : fallback;

/**
 * 미완료 할 일 — 기한이 가까운 순. 기한이 지난 것이 맨 위, 기한 없는 것은 맨 아래.
 * 기한이 같으면 우선순위(긴급 > 높음 > 보통 > 낮음), 그다음 최근 등록 순.
 */
export function compareOpenTodos(a: OrderedTodo, b: OrderedTodo): number {
  const due = time(a.dueDate, Number.POSITIVE_INFINITY) - time(b.dueDate, Number.POSITIVE_INFINITY);
  if (due) return due; // 둘 다 기한 없음이면 NaN → 다음 기준으로
  const priority = (PRIORITY_RANK[a.priority] ?? 99) - (PRIORITY_RANK[b.priority] ?? 99);
  if (priority !== 0) return priority;
  return time(b.createdAt, 0) - time(a.createdAt, 0);
}
