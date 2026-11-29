export interface AttemptScoreSummary {
  earnedPoints: number;
  maxPoints: number;
  finalScore: number;
  hasUngradedEssays: boolean;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
}

export function parseSelectedOptionIds(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function isComplexMultipleChoiceCorrect(
  options: Array<{ id: string; isCorrect: boolean }>,
  selectedOptionIds?: string | string[] | null
): boolean {
  const selected = Array.from(new Set(parseSelectedOptionIds(selectedOptionIds)));
  if (selected.length === 0) return false;
  const correctIds = options.filter((o) => o.isCorrect).map((o) => o.id);
  if (correctIds.length === 0 || selected.length !== correctIds.length) return false;
  const correctSet = new Set(correctIds);
  return selected.every((id) => correctSet.has(id));
}

export function parseMatchingAnswer(raw?: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function evaluateMatchingAnswer(
  options: Array<{ id: string; optionKey?: string; optionText?: string }>,
  answerText?: string | null
): { correctPairs: number; totalPairs: number; isAllCorrect: boolean } {
  const totalPairs = options.length;
  if (totalPairs === 0) return { correctPairs: 0, totalPairs: 0, isAllCorrect: false };
  const map = parseMatchingAnswer(answerText);
  const optById = new Map(options.map((o) => [o.id, o]));
  let correctPairs = 0;

  for (const leftOpt of options) {
    const chosenRightId = map[leftOpt.id];
    if (!chosenRightId) continue;
    if (chosenRightId === leftOpt.id) {
      correctPairs++;
    } else {
      const chosenRight = optById.get(chosenRightId);
      if (chosenRight && leftOpt.optionText && chosenRight.optionText === leftOpt.optionText) {
        correctPairs++;
      }
    }
  }

  return {
    correctPairs,
    totalPairs,
    isAllCorrect: correctPairs === totalPairs,
  };
}

export function calculateAttemptScore(
  questions: Array<{
    id: string;
    type: string;
    points: number;
    options: Array<{ id: string; isCorrect: boolean; optionKey?: string; optionText?: string }>;
  }>,
  answers: Array<{
    questionId: string;
    selectedOptionId?: string | null;
    selectedOptionIds?: string | string[] | null;
    answerText?: string | null;
    awardedPoints?: number | null;
  }>
): AttemptScoreSummary {
  let earnedPoints = 0;
  let maxPoints = 0;
  let hasUngradedEssays = false;
  let answeredCount = 0;
  let correctCount = 0;

  const answerMap = new Map(answers.map((a) => [a.questionId, a]));

  for (const q of questions) {
    maxPoints += q.points;
    const ans = answerMap.get(q.id);

    if (q.type === "MULTIPLE_CHOICE" || q.type === "TRUE_FALSE") {
      if (ans?.selectedOptionId) {
        answeredCount++;
        const chosenOpt = q.options.find((o) => o.id === ans.selectedOptionId);
        if (chosenOpt?.isCorrect) {
          earnedPoints += q.points;
          correctCount++;
        }
      }
    } else if (q.type === "COMPLEX_MULTIPLE_CHOICE") {
      const selectedIds = parseSelectedOptionIds(ans?.selectedOptionIds);
      if (selectedIds.length > 0) {
        answeredCount++;
        if (isComplexMultipleChoiceCorrect(q.options, selectedIds)) {
          earnedPoints += q.points;
          correctCount++;
        }
      }
    } else if (q.type === "MATCHING") {
      const matchMap = parseMatchingAnswer(ans?.answerText);
      if (Object.keys(matchMap).length > 0) {
        answeredCount++;
        const { correctPairs, totalPairs, isAllCorrect } = evaluateMatchingAnswer(q.options, ans?.answerText);
        if (totalPairs > 0 && correctPairs > 0) {
          earnedPoints += (correctPairs / totalPairs) * q.points;
        }
        if (isAllCorrect) {
          correctCount++;
        }
      }
    } else if (q.type === "ESSAY") {
      if (ans?.answerText && ans.answerText.trim().length > 0) {
        answeredCount++;
      }
      if (ans?.awardedPoints !== undefined && ans.awardedPoints !== null) {
        earnedPoints += ans.awardedPoints;
      } else {
        hasUngradedEssays = true;
      }
    }
  }

  const finalScore = maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 10000) / 100 : 0;

  return {
    earnedPoints: Math.round(earnedPoints * 100) / 100,
    maxPoints: Math.round(maxPoints * 100) / 100,
    finalScore,
    hasUngradedEssays,
    totalQuestions: questions.length,
    answeredCount,
    correctCount,
  };
}

export function calculateMultiAttemptFinalScore(
  attempts: Array<{ attemptNumber: number; finalScore: number | null; gradingStatus: string }>,
  gradingMethod: "HIGHEST" | "LATEST" | "AVERAGE" | string
): {
  highestScore: number;
  latestScore: number;
  averageScore: number;
  finalScore: number;
  totalAttempts: number;
} {
  if (attempts.length === 0) {
    return {
      highestScore: 0,
      latestScore: 0,
      averageScore: 0,
      finalScore: 0,
      totalAttempts: 0,
    };
  }

  const scores = attempts.map((a) => a.finalScore ?? 0);
  const highestScore = Math.max(...scores);
  const latestAttempt = [...attempts].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
  const latestScore = latestAttempt?.finalScore ?? 0;
  const sum = scores.reduce((acc, s) => acc + s, 0);
  const averageScore = Math.round((sum / scores.length) * 100) / 100;

  let finalScore = highestScore;
  if (gradingMethod === "LATEST") {
    finalScore = latestScore;
  } else if (gradingMethod === "AVERAGE") {
    finalScore = averageScore;
  }

  return {
    highestScore: Math.round(highestScore * 100) / 100,
    latestScore: Math.round(latestScore * 100) / 100,
    averageScore,
    finalScore: Math.round(finalScore * 100) / 100,
    totalAttempts: attempts.length,
  };
}
