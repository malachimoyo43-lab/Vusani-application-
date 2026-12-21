import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, PlayCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../../lib/api.ts';
import { exportCertificatePDF } from '../../lib/export.ts';
import { OFFLINE_ACADEMY_COURSES } from '../../data/offlineSeedData.ts';
import {
  awardLocalXp,
  enqueueSync,
  getLocalAcademyData,
  STORAGE_KEYS,
  writeJson,
} from '../../lib/offlineStore.ts';
import { recordLessonInMemory } from '../../lib/assistantMemory.ts';
import { touchStreak } from '../../lib/streaks.ts';
import { earnAiCredits } from '../../lib/aiCredits.ts';

interface Lesson {
  id: string;
  title: string;
  summary: string;
  keyTakeaways: string[];
  videoDuration: string;
}

interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
}

interface Course {
  id: number;
  title: string;
  category: string;
  instructor: string;
  durationMinutes: number;
  level: string;
  description: string;
  lessons: Lesson[];
  quiz: QuizQuestion[];
}

interface Enrollment {
  id: number;
  courseId: number;
  completedLessonIds: string[];
  quizScore: number | null;
  certificateCode: string | null;
  completedAt: string | null;
}

export const AcademyTool: React.FC = () => {
  const { profile, notify, refreshWorkspace } = useAuth();
  const { theme: c, isDark } = useTheme();
  const [courses, setCourses] = useState<Course[]>(() => OFFLINE_ACADEMY_COURSES);
  const [enrollments, setEnrollments] = useState<Enrollment[]>(() => getLocalAcademyData().enrollments);
  const [activeCourse, setActiveCourse] = useState<Course | null>(() => OFFLINE_ACADEMY_COURSES[0] || null);
  const [activeLessonIdx, setActiveLessonIdx] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  const loadAcademy = useCallback(async () => {
    const localData = getLocalAcademyData();
    setCourses(localData.courses);
    setEnrollments(localData.enrollments);
    try {
      const data = await apiFetch<{ courses: Course[]; enrollments: Enrollment[] }>('/api/academy');
      const safeCourses = Array.isArray(data?.courses) && data.courses.length > 0 ? data.courses : OFFLINE_ACADEMY_COURSES;
      const safeEnrollments = Array.isArray(data?.enrollments) ? data.enrollments : [];
      setCourses(safeCourses);
      setEnrollments(safeEnrollments);
      writeJson(STORAGE_KEYS.ACADEMY_ENROLLMENTS, safeEnrollments);
      if (safeCourses.length > 0 && !activeCourse) setActiveCourse(safeCourses[0]);
    } catch (err: any) {
      if (!isBackendUnavailableError(err)) {
        notify(err.message || 'Could not load courses.', 'error');
      }
    }
  }, [notify, activeCourse]);

  useEffect(() => {
    loadAcademy();
  }, [loadAcademy]);

  const safeEnrollments = Array.isArray(enrollments) ? enrollments : [];
  const safeCourses = Array.isArray(courses) ? courses : [];
  const activeEnrollment = safeEnrollments.find((e) => e.courseId === activeCourse?.id);
  const currentLesson = activeCourse?.lessons?.[activeLessonIdx];

  const markLessonComplete = async (lessonId: string) => {
    if (!activeCourse) return;
    try {
      await apiFetch('/api/academy/progress', {
        method: 'POST',
        body: JSON.stringify({ courseId: activeCourse.id, lessonId }),
      });
      recordLessonInMemory(`${activeCourse.title}: ${currentLesson?.title || lessonId}`, 'completed');
      touchStreak(true);
      earnAiCredits(50, `Completed lesson: ${currentLesson?.title || lessonId}`);
      await loadAcademy();
      await refreshWorkspace();
      notify('Lesson completed (+35 XP, +50 AI Credits).', 'success');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const list = getLocalAcademyData().enrollments;
        const idx = list.findIndex((e) => e.courseId === activeCourse.id);
        let updated: Enrollment[];
        if (idx >= 0) {
          const prev = list[idx];
          const done = Array.isArray(prev.completedLessonIds) ? prev.completedLessonIds : [];
          const nextDone = done.includes(lessonId) ? done : [...done, lessonId];
          updated = list.map((e, i) => (i === idx ? { ...e, completedLessonIds: nextDone } : e));
        } else {
          updated = [
            ...list,
            {
              id: -Date.now(),
              courseId: activeCourse.id,
              completedLessonIds: [lessonId],
              quizScore: null,
              certificateCode: null,
              completedAt: null,
            },
          ];
        }
        writeJson(STORAGE_KEYS.ACADEMY_ENROLLMENTS, updated);
        setEnrollments(updated);
        awardLocalXp(35);
        recordLessonInMemory(`${activeCourse.title}: ${currentLesson?.title || lessonId}`, 'completed');
        touchStreak(true);
        earnAiCredits(50, `Completed lesson: ${currentLesson?.title || lessonId}`);
        enqueueSync('POST', '/api/academy/progress', { courseId: activeCourse.id, lessonId });
        await refreshWorkspace();
        notify('Lesson completed locally (+35 XP, +50 AI Credits).', 'success');
      } else {
        notify(err.message || 'Could not update progress.', 'error');
      }
    }
  };

  const submitQuiz = async () => {
    if (!activeCourse) return;
    const quizList = Array.isArray(activeCourse.quiz) ? activeCourse.quiz : [];
    const total = quizList.length;
    const correct = quizList.filter((q, idx) => quizAnswers[idx] === q.correctIndex).length;
    const score = Math.round((correct / Math.max(1, total)) * 100);
    try {
      await apiFetch('/api/academy/progress', {
        method: 'POST',
        body: JSON.stringify({ courseId: activeCourse.id, quizScore: score }),
      });
      if (score >= 50) {
        recordLessonInMemory(`${activeCourse.title} Assessment`, 'completed');
        touchStreak(true);
        earnAiCredits(50, `Passed ${activeCourse.title} quiz`);
      }
      await loadAcademy();
      await refreshWorkspace();
      notify(`Quiz scored ${score}%.`, score >= 50 ? 'success' : 'info');
    } catch (err: any) {
      if (isBackendUnavailableError(err)) {
        const list = getLocalAcademyData().enrollments;
        const idx = list.findIndex((e) => e.courseId === activeCourse.id);
        const cert = score >= 50 ? `VUS-CERT-${activeCourse.id}-${Date.now().toString().slice(-5)}` : null;
        let updated: Enrollment[];
        if (idx >= 0) {
          updated = list.map((e, i) =>
            i === idx
              ? {
                  ...e,
                  quizScore: score,
                  certificateCode: e.certificateCode || cert,
                  completedAt: cert ? new Date().toISOString() : e.completedAt,
                }
              : e
          );
        } else {
          updated = [
            ...list,
            {
              id: -Date.now(),
              courseId: activeCourse.id,
              completedLessonIds: [],
              quizScore: score,
              certificateCode: cert,
              completedAt: cert ? new Date().toISOString() : null,
            },
          ];
        }
        writeJson(STORAGE_KEYS.ACADEMY_ENROLLMENTS, updated);
        setEnrollments(updated);
        if (score >= 50) {
          awardLocalXp(50);
          recordLessonInMemory(`${activeCourse.title} Assessment`, 'completed');
          touchStreak(true);
          earnAiCredits(50, `Passed ${activeCourse.title} quiz`);
        }
        enqueueSync('POST', '/api/academy/progress', { courseId: activeCourse.id, quizScore: score });
        await refreshWorkspace();
        notify(`Quiz scored ${score}% — saved locally.`, score >= 50 ? 'success' : 'info');
      } else {
        notify(err.message || 'Could not submit quiz.', 'error');
      }
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Course Catalog */}
      <div className="lg:col-span-4 space-y-4">
        <div
          className="rounded-[20px] overflow-hidden border"
          style={{
            backgroundColor: isDark ? c.card : '#FFFFFF',
            borderColor: isDark ? c.line : '#E8EDE9',
          }}
        >
          <img
            src="/src/assets/images/academy_leadership_1796404037100.jpg"
            alt="Vusani Business Academy curriculum"
            referrerPolicy="no-referrer"
            className="w-full h-36 object-cover"
          />
          <div className="p-4">
            <h2 className="font-display text-[16px] font-semibold" style={{ color: c.text }}>
              Vusani Business Academy
            </h2>
            <p className="text-[12px] mt-1" style={{ color: c.grey }}>
              Earn XP and completion certificates.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {safeCourses.map((c) => {
            const enr = safeEnrollments.find((e) => e.courseId === c.id);
            const doneCount = enr?.completedLessonIds?.length ?? 0;
            const totalLessons = c?.lessons?.length ?? 0;
            return (
              <button
                key={c.id}
                onClick={() => {
                  setActiveCourse(c);
                  setActiveLessonIdx(0);
                  setQuizAnswers({});
                }}
                className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                  activeCourse?.id === c.id
                    ? 'border-[#0F5F2F] bg-white dark:bg-[#171C19] shadow-sm'
                    : 'border-black/10 dark:border-white/10 bg-white/70 dark:bg-[#171C19]/70'
                }`}
              >
                <p className="text-xs font-medium text-[#0F5F2F] dark:text-[#B7F36B]">
                  {c.category} · {c.level} · {c.durationMinutes} min
                </p>
                <h3 className="font-display text-sm font-bold mt-1">{c.title}</h3>
                <p className="text-xs text-[#171C19]/60 dark:text-[#F7F7F0]/60 mt-2">
                  Progress: {doneCount}/{totalLessons} lessons
                  {enr?.certificateCode ? ' · Certified' : ''}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Course Player & Quiz */}
      <div className="lg:col-span-8 rounded-2xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#171C19] p-6 space-y-6">
        {!activeCourse ? (
          <p className="text-sm text-[#171C19]/60">Select a course on the left.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-black/10 dark:border-white/10">
              <div>
                <p className="text-xs text-[#0F5F2F] dark:text-[#B7F36B] font-medium">{activeCourse.instructor}</p>
                <h2 className="font-display text-2xl font-bold mt-1">{activeCourse.title}</h2>
                <p className="text-sm text-[#171C19]/75 dark:text-[#F7F7F0]/75 mt-1">{activeCourse.description}</p>
              </div>
              {activeEnrollment?.certificateCode && (
                <button
                  onClick={() =>
                    exportCertificatePDF({
                      studentName: profile?.displayName || profile?.email || 'Vusani Graduate',
                      courseTitle: activeCourse.title,
                      certificateCode: activeEnrollment.certificateCode!,
                      completedDate: new Date().toLocaleDateString(),
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 h-[44px] rounded-[14px] text-[13px] font-semibold cursor-pointer"
                  style={{ backgroundColor: c.primary, color: c.onPrimary }}
                >
                  <Award className="w-4 h-4" />
                  Download Certificate
                </button>
              )}
            </div>

            {/* Lesson Tabs */}
            <div className="flex flex-wrap gap-2">
              {(activeCourse.lessons ?? []).map((l, idx) => {
                const isDone = (activeEnrollment?.completedLessonIds ?? []).includes(l.id);
                return (
                  <button
                    key={l.id}
                    onClick={() => setActiveLessonIdx(idx)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border ${
                      activeLessonIdx === idx
                        ? 'bg-[#0F5F2F] text-white border-[#0F5F2F]'
                        : 'border-black/15 dark:border-white/15'
                    }`}
                  >
                    {isDone ? <CheckCircle2 className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                    Lesson {idx + 1}
                  </button>
                );
              })}
            </div>

            {currentLesson && (
              <div
                className="rounded-[16px] border p-5 space-y-4"
                style={{
                  backgroundColor: isDark ? c.bg : '#FFFFFF',
                  borderColor: isDark ? c.line : '#E8EDE9',
                }}
              >
                <div className="flex items-center justify-between gap-4">
                  <h3 className="font-display text-lg font-bold">{currentLesson.title}</h3>
                  <span className="text-xs font-mono-num text-[#171C19]/60 dark:text-[#F7F7F0]/60">
                    {currentLesson.videoDuration}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-[#171C19]/80 dark:text-[#F7F7F0]/80">
                  {currentLesson.summary}
                </p>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">Key Action Takeaways</p>
                  <ul className="list-disc pl-5 text-sm space-y-1">
                    {(currentLesson.keyTakeaways ?? []).map((k) => (
                      <li key={k}>{k}</li>
                    ))}
                  </ul>
                </div>
                <button
                  onClick={() => markLessonComplete(currentLesson.id)}
                  className="px-4 py-2 rounded-xl bg-[#0F5F2F] text-white text-xs font-semibold"
                >
                  {(activeEnrollment?.completedLessonIds ?? []).includes(currentLesson.id)
                    ? 'Completed'
                    : 'Mark Lesson Complete (+35 XP)'}
                </button>
              </div>
            )}

            {/* Assessment Quiz */}
            <div className="pt-4 border-t border-black/10 dark:border-white/10 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold">Course Assessment Quiz</h3>
                {activeEnrollment?.quizScore !== null && activeEnrollment?.quizScore !== undefined && (
                  <span className="font-mono-num text-xs font-semibold text-[#0F5F2F] dark:text-[#B7F36B]">
                    Latest Score: {activeEnrollment.quizScore}%
                  </span>
                )}
              </div>
              {(activeCourse.quiz ?? []).map((q, qIdx) => (
                <div key={qIdx} className="space-y-2">
                  <p className="text-sm font-medium">{qIdx + 1}. {q.question}</p>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {(q.options ?? []).map((opt, oIdx) => (
                      <button
                        key={oIdx}
                        onClick={() => setQuizAnswers({ ...quizAnswers, [qIdx]: oIdx })}
                        className={`p-2.5 rounded-xl border text-left text-xs transition-colors ${
                          quizAnswers[qIdx] === oIdx
                            ? 'border-[#0F5F2F] bg-[#0F5F2F]/10 font-semibold'
                            : 'border-black/10 dark:border-white/10'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <button
                onClick={submitQuiz}
                className="px-5 h-[52px] rounded-[16px] text-[14px] font-semibold cursor-pointer"
                style={{ backgroundColor: c.primary, color: c.onPrimary }}
              >
                Submit Assessment
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
