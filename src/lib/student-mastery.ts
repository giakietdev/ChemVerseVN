import { prisma } from "@/lib/prisma";
import { gradeFullExam, type QuestionGradingInput } from "@/lib/exam-grading";
import {
  getHiddenAnswerExamIdsForStudent,
  resolveBlockedAnswerExamIds,
} from "@/lib/exam-answer-visibility";

export type TopicMasteryStatus = "UNSTARTED" | "WEAK" | "DEVELOPING" | "MASTERED";

export interface TopicMasterySourceTopic {
  id: string;
  code: string;
  elementSymbol: string;
  atomicNumber: number;
  title: string;
  grade: number;
  textbookSeries: string;
  colorAccent: string;
  orderIndex: number;
  lessons: Array<{
    id: string;
    slug: string;
    title: string;
  }>;
}

export interface TopicMasterySourceSubmission {
  id: string;
  examId: string;
  answersJson: string;
  exam: {
    questions: Array<
      QuestionGradingInput & {
        topicId: string | null;
      }
    >;
  };
}

export interface TopicMasteryItem {
  topicId: string;
  code: string;
  elementSymbol: string;
  atomicNumber: number;
  title: string;
  grade: number;
  textbookSeries: string;
  colorAccent: string;
  orderIndex: number;
  totalLessons: number;
  completedLessons: number;
  lessonCompletionPct: number;
  examAttemptedItems: number;
  examCorrectItems: number;
  examAccuracyPct: number | null;
  activeMistakeCount: number;
  masteryScore: number | null;
  status: TopicMasteryStatus;
  firstLessonSlug: string | null;
  firstLessonTitle: string | null;
}

export interface TopicMasteryResult {
  topics: TopicMasteryItem[];
  weakestTopics: TopicMasteryItem[];
  summary: {
    totalTopics: number;
    startedTopics: number;
    masteredTopics: number;
    activeMistakesTotal: number;
    averageMastery: number | null;
  };
}

function parseAnswersJsonSafe(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function resolveMasteryStatus(score: number | null): TopicMasteryStatus {
  if (score === null) return "UNSTARTED";
  if (score < 50) return "WEAK";
  if (score < 80) return "DEVELOPING";
  return "MASTERED";
}

function accumulateSubmissionTopicStats(
  submissions: TopicMasterySourceSubmission[]
): Map<string, { attempted: number; correct: number }> {
  const topicExamStats = new Map<string, { attempted: number; correct: number }>();

  for (const sub of submissions) {
    const questions = sub.exam?.questions ?? [];
    if (questions.length === 0) continue;

    const grading = gradeFullExam(questions, parseAnswersJsonSafe(sub.answersJson));

    for (const q of questions) {
      if (!q.topicId) continue;
      const qRes = grading.questionResults[q.orderIndex];
      if (!qRes) continue;

      const stat = topicExamStats.get(q.topicId) ?? { attempted: 0, correct: 0 };
      const isPart2 = q.partNumber === 2 || (!q.partNumber && q.type === "TRUE_FALSE_GROUP");
      const subItems = isPart2 ? Object.values(qRes.subResults ?? {}) : [];

      if (subItems.length > 0) {
        stat.attempted += subItems.length;
        stat.correct += subItems.filter((item) => item.isMatch).length;
      } else {
        stat.attempted += 1;
        if (qRes.isCorrect) stat.correct += 1;
      }

      topicExamStats.set(q.topicId, stat);
    }
  }

  return topicExamStats;
}

/**
 * Pure function tính bản đồ độ thông thạo 13 chuyên đề GDPT 2018:
 * - `lessonCompletionPct = totalLessons > 0 ? (completedLessons / totalLessons) * 100 : 0`
 * - `examAccuracyPct = examAttemptedItems > 0 ? (examCorrectItems / examAttemptedItems) * 100 : null`
 * - `masteryScore`:
 *   + Cả bài thi & bài giảng (`completedLessons > 0`): `Math.round(examAccuracyPct * 0.7 + lessonCompletionPct * 0.3)`
 *   + Chỉ bài thi: `Math.round(examAccuracyPct)`
 *   + Chỉ bài giảng (`completedLessons > 0`): `Math.round(lessonCompletionPct * 0.5)`
 *   + Chưa học/chưa làm: `null` (`status: "UNSTARTED"`)
 */
export function computeTopicMasteryFromData(params: {
  topics: TopicMasterySourceTopic[];
  completedLessonIds: Iterable<string>;
  submissions: TopicMasterySourceSubmission[];
  activeMistakeCountByTopicId: Map<string, number> | Record<string, number>;
}): TopicMasteryResult {
  const completedSet = new Set(params.completedLessonIds);
  const mistakeCountMap =
    params.activeMistakeCountByTopicId instanceof Map
      ? params.activeMistakeCountByTopicId
      : new Map(Object.entries(params.activeMistakeCountByTopicId));

  const topicExamStats = accumulateSubmissionTopicStats(params.submissions);

  const orderedTopics = [...params.topics].sort((a, b) => {
    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    if (a.grade !== b.grade) return a.grade - b.grade;
    return a.title.localeCompare(b.title);
  });

  let startedTopics = 0;
  let masteredTopics = 0;
  let activeMistakesTotal = 0;
  let masteryScoreSum = 0;

  const topics: TopicMasteryItem[] = orderedTopics.map((topic) => {
    const totalLessons = topic.lessons.length;
    const completedLessons = topic.lessons.reduce(
      (acc, l) => acc + (completedSet.has(l.id) ? 1 : 0),
      0
    );
    const lessonCompletionPct =
      totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 1000) / 10 : 0;

    const examStat = topicExamStats.get(topic.id) ?? { attempted: 0, correct: 0 };
    const examAccuracyPct =
      examStat.attempted > 0
        ? Math.round((examStat.correct / examStat.attempted) * 1000) / 10
        : null;

    const hasExam = examAccuracyPct !== null;
    const hasLessons = completedLessons > 0;

    let masteryScore: number | null = null;
    if (hasExam && hasLessons) {
      masteryScore = Math.round(examAccuracyPct * 0.7 + lessonCompletionPct * 0.3);
    } else if (hasExam) {
      masteryScore = Math.round(examAccuracyPct);
    } else if (hasLessons) {
      masteryScore = Math.round(lessonCompletionPct * 0.5);
    }

    if (masteryScore !== null) {
      masteryScore = Math.max(0, Math.min(100, masteryScore));
      startedTopics += 1;
      masteryScoreSum += masteryScore;
    }

    const status = resolveMasteryStatus(masteryScore);
    if (status === "MASTERED") {
      masteredTopics += 1;
    }

    const activeMistakeCount = mistakeCountMap.get(topic.id) ?? 0;
    activeMistakesTotal += activeMistakeCount;

    const firstLesson = topic.lessons[0] ?? null;

    return {
      topicId: topic.id,
      code: topic.code,
      elementSymbol: topic.elementSymbol,
      atomicNumber: topic.atomicNumber,
      title: topic.title,
      grade: topic.grade,
      textbookSeries: topic.textbookSeries,
      colorAccent: topic.colorAccent,
      orderIndex: topic.orderIndex,
      totalLessons,
      completedLessons,
      lessonCompletionPct,
      examAttemptedItems: examStat.attempted,
      examCorrectItems: examStat.correct,
      examAccuracyPct,
      activeMistakeCount,
      masteryScore,
      status,
      firstLessonSlug: firstLesson?.slug ?? null,
      firstLessonTitle: firstLesson?.title ?? null,
    };
  });

  // Top 2 chuyên đề yếu nhất trong số các chuyên đề đã bắt đầu hoặc đang có lỗi sai
  const weakestTopics = topics
    .filter((t) => t.masteryScore !== null || t.activeMistakeCount > 0)
    .sort((a, b) => {
      const scoreA = a.masteryScore ?? 0;
      const scoreB = b.masteryScore ?? 0;
      if (scoreA !== scoreB) return scoreA - scoreB;
      if (b.activeMistakeCount !== a.activeMistakeCount) {
        return b.activeMistakeCount - a.activeMistakeCount;
      }
      return a.orderIndex - b.orderIndex;
    })
    .slice(0, 2);

  return {
    topics,
    weakestTopics,
    summary: {
      totalTopics: topics.length,
      startedTopics,
      masteredTopics,
      activeMistakesTotal,
      averageMastery: startedTopics > 0 ? Math.round(masteryScoreSum / startedTopics) : null,
    },
  };
}

/**
 * Tải dữ liệu bằng đúng 4 truy vấn song song (0 N+1) để dựng bản đồ 13 chuyên đề.
 */
export async function computeStudentTopicMastery(userId: string): Promise<TopicMasteryResult> {
  const [topics, lessonProgressRows, submissions, hiddenExamIds, activeMistakeRows] =
    await Promise.all([
      prisma.topic.findMany({
        orderBy: [{ orderIndex: "asc" }, { grade: "asc" }],
        select: {
          id: true,
          code: true,
          elementSymbol: true,
          atomicNumber: true,
          title: true,
          grade: true,
          textbookSeries: true,
          colorAccent: true,
          orderIndex: true,
          lessons: {
            orderBy: { orderIndex: "asc" },
            select: {
              id: true,
              slug: true,
              title: true,
            },
          },
        },
      }),
      prisma.lessonProgress.findMany({
        where: { userId },
        select: { lessonId: true },
      }),
      prisma.examSubmission.findMany({
        where: { userId },
        orderBy: { submittedAt: "desc" },
        take: 50,
        select: {
          id: true,
          examId: true,
          answersJson: true,
          exam: {
            select: {
              questions: {
                select: {
                  id: true,
                  topicId: true,
                  partNumber: true,
                  orderIndex: true,
                  type: true,
                  cognitiveLevel: true,
                  stem: true,
                  correctOption: true,
                  statementsJson: true,
                  shortAnswerValue: true,
                  shortAnswerTolerance: true,
                  shortAnswerUnit: true,
                  explanation: true,
                  conservationMethod: true,
                  commonMisconception: true,
                },
              },
            },
          },
        },
      }),
      getHiddenAnswerExamIdsForStudent(userId),
      prisma.studentMistake.findMany({
        where: {
          userId,
          status: "ACTIVE",
          topicId: { not: null },
        },
        select: {
          topicId: true,
          examId: true,
        },
      }),
    ]);

  const candidateExamIds = [
    ...submissions.map((s) => s.examId),
    ...activeMistakeRows
      .map((row) => row.examId)
      .filter((id): id is string => Boolean(id)),
  ];
  const blockedExamIds = await resolveBlockedAnswerExamIds(userId, candidateExamIds);
  for (const hiddenId of hiddenExamIds) {
    blockedExamIds.add(hiddenId);
  }

  const safeSubmissions = submissions.filter((s) => !blockedExamIds.has(s.examId));

  const activeMistakeCountByTopicId = new Map<string, number>();
  for (const row of activeMistakeRows) {
    if (!row.topicId) continue;
    if (row.examId && blockedExamIds.has(row.examId)) continue;
    activeMistakeCountByTopicId.set(
      row.topicId,
      (activeMistakeCountByTopicId.get(row.topicId) ?? 0) + 1
    );
  }

  return computeTopicMasteryFromData({
    topics,
    completedLessonIds: lessonProgressRows.map((r) => r.lessonId),
    submissions: safeSubmissions,
    activeMistakeCountByTopicId,
  });
}
