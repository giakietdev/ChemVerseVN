import { Prisma, QuestionType, TextbookSeries } from "@prisma/client";
import { createExamWithUniqueCode } from "@/lib/exam-code";

export interface CloneableQuestionInput {
  topicId: string | null;
  type: QuestionType;
  partNumber: number;
  orderIndex: number;
  cognitiveLevel: string;
  stem: string;
  optionsJson: string | null;
  correctOption: string | null;
  statementsJson: string | null;
  shortAnswerValue: number | null;
  shortAnswerTolerance: number | null;
  shortAnswerUnit: string | null;
  explanation: string;
  conservationMethod: string | null;
  commonMisconception: string | null;
}

export interface CloneableExamSource {
  title: string;
  description: string;
  grade: number;
  textbookSeries: TextbookSeries;
  durationMinutes: number;
  totalScore: number;
  isAiGenerated: boolean;
  questions: CloneableQuestionInput[];
}

export interface CloneExamInTxOptions {
  ownerId: string;
  title: string;
  codePrefix: string;
}

/**
 * Nhân bản tuần tự 1 đề thi cùng toàn bộ câu hỏi bên trong interactive `prisma.$transaction`.
 * - Tuân thủ PM-011: chỉ dùng `await` tuần tự, tuyệt đối không `Promise.all` trong `tx`.
 * - Đề bản sao luôn khởi tạo ở trạng thái riêng tư (`isPublished: false, isDepartmentShared: false`).
 */
export async function cloneExamInTx(
  tx: Prisma.TransactionClient,
  sourceExam: CloneableExamSource,
  options: CloneExamInTxOptions
) {
  const createdExam = await createExamWithUniqueCode(options.codePrefix, (code) =>
    tx.exam.create({
      data: {
        code,
        title: options.title,
        description: sourceExam.description,
        grade: sourceExam.grade,
        textbookSeries: sourceExam.textbookSeries,
        durationMinutes: sourceExam.durationMinutes,
        totalScore: sourceExam.totalScore,
        isPublished: false,
        isDepartmentShared: false,
        isAiGenerated: sourceExam.isAiGenerated,
        createdById: options.ownerId,
      },
    })
  );

  if (sourceExam.questions.length > 0) {
    await tx.question.createMany({
      data: sourceExam.questions.map((q) => ({
        examId: createdExam.id,
        topicId: q.topicId,
        type: q.type,
        partNumber: q.partNumber,
        orderIndex: q.orderIndex,
        cognitiveLevel: q.cognitiveLevel,
        stem: q.stem,
        optionsJson: q.optionsJson,
        correctOption: q.correctOption,
        statementsJson: q.statementsJson,
        shortAnswerValue: q.shortAnswerValue,
        shortAnswerTolerance: q.shortAnswerTolerance,
        shortAnswerUnit: q.shortAnswerUnit,
        explanation: q.explanation,
        conservationMethod: q.conservationMethod,
        commonMisconception: q.commonMisconception,
      })),
    });
  }

  return createdExam;
}
