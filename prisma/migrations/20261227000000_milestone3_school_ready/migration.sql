-- AlterTable
ALTER TABLE "Exam" ADD COLUMN     "isDepartmentShared" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ExamAttempt" ADD COLUMN     "shuffleOptions" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shuffleQuestions" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shuffleSeed" TEXT;

-- AlterTable
ALTER TABLE "Classroom" ADD COLUMN     "isJoinLocked" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ClassroomAssignment" ADD COLUMN     "shuffleOptions" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "shuffleQuestions" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "StudentMistake" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "subKey" TEXT NOT NULL DEFAULT '',
    "topicId" TEXT,
    "examId" TEXT,
    "wrongCount" INTEGER NOT NULL DEFAULT 1,
    "consecutiveRight" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "lastWrongAnswer" TEXT,
    "lastWrongAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReviewedAt" TIMESTAMP(3),
    "masteredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentMistake_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Exam_isDepartmentShared_grade_idx" ON "Exam"("isDepartmentShared", "grade");

-- CreateIndex
CREATE INDEX "StudentMistake_userId_status_topicId_idx" ON "StudentMistake"("userId", "status", "topicId");

-- CreateIndex
CREATE INDEX "StudentMistake_userId_status_lastWrongAt_idx" ON "StudentMistake"("userId", "status", "lastWrongAt");

-- CreateIndex
CREATE INDEX "StudentMistake_questionId_idx" ON "StudentMistake"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentMistake_userId_questionId_subKey_key" ON "StudentMistake"("userId", "questionId", "subKey");

-- AddForeignKey
ALTER TABLE "StudentMistake" ADD CONSTRAINT "StudentMistake_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentMistake" ADD CONSTRAINT "StudentMistake_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentMistake" ADD CONSTRAINT "StudentMistake_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "Topic"("id") ON DELETE SET NULL ON UPDATE CASCADE;
