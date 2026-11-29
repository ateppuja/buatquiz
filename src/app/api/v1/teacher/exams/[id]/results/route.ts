import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isComplexMultipleChoiceCorrect, parseSelectedOptionIds, evaluateMatchingAnswer, parseMatchingAnswer } from "@/lib/scoring";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { id: examId } = params;

    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      include: {
        school: true,
        teacher: true,
        subject: true,
        questions: {
          include: {
            options: { orderBy: { orderIndex: "asc" } },
          },
          orderBy: { orderIndex: "asc" },
        },
      },
    });

    if (!exam || exam.schoolId !== session.schoolId) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Ujian tidak ditemukan." } },
        { status: 404 }
      );
    }

    // Fetch all attempts with answers and student details
    const attempts = await prisma.examAttempt.findMany({
      where: { examId },
      include: {
        student: { include: { class: true } },
        answers: {
          include: {
            question: true,
            selectedOption: true,
          },
        },
      },
      orderBy: [{ student: { name: "asc" } }, { attemptNumber: "asc" }],
    });

    const examResults = await prisma.examResult.findMany({
      where: { examId },
    });
    const resultMap = new Map(examResults.map((r) => [r.studentId, r]));

    const schoolClasses = await prisma.class.findMany({
      where: { schoolId: session.schoolId },
      orderBy: { name: "asc" },
    });

    // Group by student
    const studentMap = new Map<string, any>();

    for (const att of attempts) {
      if (!studentMap.has(att.studentId)) {
        const res = resultMap.get(att.studentId);
        studentMap.set(att.studentId, {
          studentId: att.studentId,
          nis: att.student.nis,
          name: att.student.name,
          classId: att.student.classId,
          className: att.student.class.name,
          pin: att.student.pin,
          finalScore: res?.finalScore ?? att.finalScore ?? 0,
          highestScore: res?.highestScore ?? att.finalScore ?? 0,
          latestScore: res?.latestScore ?? att.finalScore ?? 0,
          averageScore: res?.averageScore ?? att.finalScore ?? 0,
          gradingStatus: res?.gradingStatus ?? att.gradingStatus,
          isPublished: res?.isPublished ?? (exam.resultVisibility === "IMMEDIATE"),
          totalAttempts: 0,
          attempts: [],
        });
      }

      const st = studentMap.get(att.studentId);
      st.totalAttempts++;
      st.attempts.push({
        id: att.id,
        attemptNumber: att.attemptNumber,
        status: att.status,
        startedAt: att.startedAt,
        submittedAt: att.submittedAt,
        earnedPoints: att.earnedPoints,
        maxPoints: att.maxPoints,
        finalScore: att.finalScore,
        gradingStatus: att.gradingStatus,
        tabSwitchCount: att.tabSwitchCount || 0,
        answers: att.answers.map((a) => {
          const isMcqOrTf = a.question.type === "MULTIPLE_CHOICE" || a.question.type === "TRUE_FALSE";
          const isComplex = a.question.type === "COMPLEX_MULTIPLE_CHOICE";
          const isMatching = a.question.type === "MATCHING";
          const fullQ = exam.questions.find((eq) => eq.id === a.questionId);
          const selectedOptionIds = parseSelectedOptionIds(a.selectedOptionIds);
          const selectedOptionKeys = isComplex && fullQ
            ? fullQ.options.filter((o) => selectedOptionIds.includes(o.id)).map((o) => o.optionKey)
            : [];

          const isCorrect = isMcqOrTf
            ? (a.selectedOptionId ? Boolean(a.selectedOption?.isCorrect) : false)
            : isComplex && fullQ
            ? (selectedOptionIds.length > 0 ? isComplexMultipleChoiceCorrect(fullQ.options, selectedOptionIds) : false)
            : isMatching && fullQ
            ? (Object.keys(parseMatchingAnswer(a.answerText)).length > 0
                ? evaluateMatchingAnswer(fullQ.options, a.answerText).isAllCorrect
                : false)
            : (a.awardedPoints !== null && a.awardedPoints !== undefined ? a.awardedPoints > 0 : null);

          return {
            id: a.id,
            questionId: a.questionId,
            questionType: a.question.type,
            questionText: a.question.questionText,
            questionImage: a.question.questionImage,
            points: a.question.points,
            selectedOptionId: a.selectedOptionId,
            selectedOptionIds,
            selectedOptionKeys,
            selectedOptionKey: a.selectedOption?.optionKey || null,
            selectedOptionText: a.selectedOption?.optionText || null,
            isCorrect,
            isCorrectOption: a.selectedOption?.isCorrect ?? null,
            answerText: a.answerText,
            awardedPoints: a.awardedPoints,
            feedback: a.feedback,
          };
        }),
      });
    }

    const participants = Array.from(studentMap.values());

    // Compute aggregate statistics
    const scores = participants.map((p) => p.finalScore).filter((s) => s !== null && s !== undefined) as number[];
    const allDurations = attempts
      .filter((a) => a.startedAt && a.submittedAt)
      .map((a) => (new Date(a.submittedAt!).getTime() - new Date(a.startedAt).getTime()) / (1000 * 60));

    const avgDuration = allDurations.length > 0
      ? Math.round((allDurations.reduce((a, b) => a + b, 0) / allDurations.length) * 10) / 10
      : 0;

    const stats = {
      totalParticipants: participants.length,
      averageScore: scores.length > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : 0,
      highestScore: scores.length > 0 ? Math.max(...scores) : 0,
      lowestScore: scores.length > 0 ? Math.min(...scores) : 0,
      averageDurationMinutes: avgDuration,
      pendingGradingCount: participants.filter((p) => p.gradingStatus === "PENDING").length,
    };

    return NextResponse.json({
      success: true,
      data: {
        exam: {
          id: exam.id,
          title: exam.title,
          examCode: exam.examCode,
          subjectName: exam.subject.name,
          schoolName: exam.school?.name || "Sekolah",
          teacherName: exam.teacher?.name || session.name || "Guru",
          gradingMethod: exam.gradingMethod,
          resultVisibility: exam.resultVisibility,
          maxAttempts: exam.maxAttempts,
          status: exam.status,
        },
        questions: exam.questions,
        stats,
        participants,
        classes: schoolClasses.map((c) => ({ id: c.id, name: c.name, gradeLevel: c.gradeLevel })),
      },
    });
  } catch (error: any) {
    console.error("Get exam results error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal memuat hasil ujian." } },
      { status: 500 }
    );
  }
}
